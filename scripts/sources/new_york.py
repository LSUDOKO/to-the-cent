#!/usr/bin/env python3
"""Real electricity bills of the New York City Housing Authority, and the prices published for them.

Bills:  NYC Open Data, dataset jr24-e7cr. Prices: New York State Open Data, dataset tj6m-a24c.
Both are public records. Only the supply energy charge is kept, because it is the only charge
with a published price. Meter numbers and addresses are dropped.

Run:  python3 -I scripts/sources/new_york.py [folder with yr-YYYY.json and nypa.json already downloaded]
"""
import csv, gzip, io, json, pathlib, sys, urllib.parse, urllib.request

BILLS = "https://data.cityofnewyork.us/resource/jr24-e7cr.json"
PRICES = "https://data.ny.gov/resource/tj6m-a24c.json"
CLASSES = {"GOV/NYC/062": "62", "GOV/NYC/068": "68", "GOV/NYC/069": "69"}
YEARS = range(2017, 2026)
# The state calls the same customer group "NYC Customers" up to 2017 and "ST - 120" from 2018.
NYC = {"NYC Customers", "ST - 120"}
OUT = pathlib.Path(__file__).resolve().parents[2] / "data" / "new-york"


def fetch(url: str, where: str | None) -> list[dict]:
    rows: list[dict] = []
    while True:
        query = {"$limit": 50000, "$offset": len(rows), "$order": ":id"}
        if where:
            query["$where"] = where
        with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(query)}", timeout=120) as reply:
            page = json.load(reply)
        rows += page
        if len(page) < 50000:
            return rows


def load(cache: pathlib.Path | None, name: str, url: str, where: str | None) -> list[dict]:
    if cache and (cache / name).exists():
        rows = json.loads((cache / name).read_text())
        if isinstance(rows, list) and rows:
            return rows
    return fetch(url, where)


def main() -> None:
    cache = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
    OUT.mkdir(parents=True, exist_ok=True)
    bills, skipped = [], 0
    for year in YEARS:
        where = f"revenue_month between '{year}-01' and '{year}-12' and rate_class like 'GOV/NYC/06%'"
        kept = 0
        for row in load(cache, f"yr-{year}.json", BILLS, where):
            code = CLASSES.get(row.get("rate_class", ""))
            if not code:
                continue
            try:
                energy, charge = float(row["consumption_kwh"]), float(row["kwh_charges"])
            except (KeyError, ValueError):
                energy = charge = 0
            if energy <= 0 or charge <= 0:
                skipped += 1
                continue
            kept += 1
            bills.append([row["revenue_month"], code, row["consumption_kwh"], row["kwh_charges"], row.get("estimated", ""), row.get("umis_bill_id", "")])
        print(year, kept, file=sys.stderr)
    bills.sort()
    text = io.StringIO()
    writer = csv.writer(text, lineterminator="\n")
    writer.writerow(["month", "class", "kwh", "charge", "estimated", "bill_id"])
    writer.writerows(bills)
    (OUT / "bills.csv.gz").write_bytes(gzip.compress(text.getvalue().encode(), 9, mtime=0))

    prices = sorted(
        {
            (row["data_as_of"][:4], row["service_classification"][3:5], row["period"].lower(), row["production_energy_price_mills_kwh"])
            for row in load(cache, "nypa.json", PRICES, None)
            if row.get("ratetype") == "Conventional"
            and row["governmental_entity"] in NYC
            and int(row["data_as_of"][:4]) in YEARS
            and row["service_classification"][3:5] in CLASSES.values()
            and row.get("production_energy_price_mills_kwh")
        }
    )
    body = {"bills": "https://data.cityofnewyork.us/d/jr24-e7cr", "prices": "https://data.ny.gov/d/tj6m-a24c", "skippedZeroCharges": skipped,
            "published": [dict(zip(("year", "class", "season", "mills"), row)) for row in prices]}
    (OUT / "prices.json").write_text(json.dumps(body, indent=1) + "\n")
    print(len(bills), "charges,", skipped, "skipped,", len(prices), "prices", file=sys.stderr)


if __name__ == "__main__":
    main()
