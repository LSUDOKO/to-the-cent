"""Ask Kingsport Power's own bill calculator for the right answer to many example bills.

The spreadsheet is opened read-only with macros disabled. Inputs are typed into its input sheet,
LibreOffice recalculates, and every charge line is read back. Nothing here knows any rate.

usage: /usr/bin/python3 -I kingsport_answers.py calculator.xlsm data/kingsport/answers.json
"""
import hashlib, json, os, random, subprocess, sys, tempfile, time
import uno
from com.sun.star.beans import PropertyValue

SOURCE = "https://qa.appalachianpower.com/lib/docs/ratesandtariffs/Tennessee/KingsportPowerCompany-CommercialIndustrialBillCalculator-Nov_1_2026.xlsm"
SHA256 = "37d5a17e306a49f817c626d37966cce435248a2ecd12c48bf426f7dfe32300db"
CELLS = dict(contract_demand="B17", prior_peak_demand="B18", kw="B20", off_peak_kw="B21", on_peak_kwh="B22",
             off_peak_kwh="B23", kvar="B24", kvarh="B26")

# schedule id: (sheet, name in the price book, demand range)
SCHEDULES = {
    "sgs": ("SGS", "Small General Service (S.G.S.)", (1, 9)),
    "mgs-secondary": ("MGS Sec", "Medium General Service (M.G.S.), Secondary voltage", (4, 110)),
    "mgs-primary": ("MGS Pri", "Medium General Service (M.G.S.), Primary voltage", (4, 110)),
    "gs-tod": ("GS-TOD Sec", "General Service Time-of-Day (G.S.-T.O.D.)", (10, 100)),
    "lgs-secondary": ("LGS Sec ", "Large General Service (L.G.S.), Secondary voltage", (40, 900)),
    "lgs-primary": ("LGS Pri", "Large General Service (L.G.S.), Primary voltage", (40, 900)),
    "lgs-transmission": ("LGS Trans", "Large General Service (L.G.S.), Subtransmission/Transmission voltage", (40, 900)),
    "ip-secondary": ("IP Sec", "Industrial Power (I.P.), Secondary voltage", (2500, 9000)),
    "ip-primary": ("IP Pri", "Industrial Power (I.P.), Primary voltage", (2500, 9000)),
    "ip-transmission": ("IP Trans", "Industrial Power (I.P.), Subtransmission/Transmission voltage", (2500, 9000)),
    "ehg": ("EHG", "Electric Heating General (E.H.G.)", (5, 200)),
    "church": ("CS", "Church Service (C.S.)", (1, 60)),
}
CASES = 40
# A schedule the same customer could be put on by mistake.
NEIGHBOUR = {
    "sgs": "church", "church": "sgs", "gs-tod": "mgs-secondary", "ehg": "mgs-secondary",
    "mgs-secondary": "lgs-secondary", "lgs-secondary": "mgs-secondary", "mgs-primary": "lgs-primary",
    "lgs-primary": "mgs-primary", "lgs-transmission": "lgs-primary", "ip-secondary": "ip-primary",
    "ip-primary": "ip-secondary", "ip-transmission": "ip-primary",
}


def cases(schedule, low, high):
    """Whole-number edge cases first, then ordinary months, then meters that report fractions."""
    rng = random.Random(f"to-the-cent/{schedule}")
    for n in range(CASES):
        kw = rng.randint(low, high)
        hours = rng.choice([60, 150, 199, 200, 201, 320, 500])
        kwh = kw * hours + rng.choice([-1, 0, 0, 1])
        if n < 6:
            kw = [low, low + 1, (low + high) // 2, high, low, high][n]
            kwh = [0, 599, 600, 601, 200 * kw, 200 * kw + 1][n]
        if n >= 30:
            kw = round(kw + rng.choice([0.2, 0.4, 0.5, 0.6, 0.8]), 1)
        off = rng.randint(0, max(kwh, 0))
        # Only Industrial Power bills off-peak demand apart, so elsewhere the peak is always on-peak.
        peaks = [0.5, 0.9, 1.2] if schedule.startswith("ip-") else [0.5, 0.9]
        yield dict(kw=kw, off_peak_kw=round(kw * rng.choice(peaks)), on_peak_kwh=kwh - off, off_peak_kwh=off,
                   kvar=round(kw * rng.choice([0, 0.3, 0.7])), kvarh=round(kwh * rng.choice([0, 0.2, 0.5])),
                   contract_demand=rng.choice([0, 0, high]), prior_peak_demand=rng.choice([0, 0, round(high * 0.8)]))


def prop(name, value):
    p = PropertyValue()
    p.Name, p.Value = name, value
    return p


book, out = os.path.abspath(sys.argv[1]), sys.argv[2]
digest = hashlib.sha256(open(book, "rb").read()).hexdigest()
if digest != SHA256:
    sys.exit(f"This is not the calculator the project was built on: {digest}")
profile = tempfile.mkdtemp(prefix="ttc-office-")
office = subprocess.Popen(["soffice", "--headless", "--invisible", "--norestore", "--nologo", f"-env:UserInstallation=file://{profile}",
                           "--accept=pipe,name=ttc;urp;"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    resolver = uno.getComponentContext().ServiceManager.createInstance("com.sun.star.bridge.UnoUrlResolver")
    for _ in range(80):
        try:
            context = resolver.resolve("uno:pipe,name=ttc;urp;StarOffice.ComponentContext")
            break
        except Exception:
            time.sleep(0.5)
    else:
        sys.exit("LibreOffice did not start")
    desktop = context.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", context)
    # MacroExecutionMode 0: never run macros from the downloaded file.
    doc = desktop.loadComponentFromURL("file://" + book, "_blank", 0, (prop("Hidden", True), prop("ReadOnly", True), prop("MacroExecutionMode", 0)))
    entry = doc.Sheets.getByName("Customer Load Information")
    result = {}

    def enter(usage):
        for name, ref in CELLS.items():
            entry.getCellRangeByName(ref).Value = usage[name]
        doc.calculateAll()

    def total_of(schedule):
        sheet = doc.Sheets.getByName(SCHEDULES[schedule][0])
        row = next(r for r in range(20, 60) if sheet.getCellRangeByName(f"A{r}").String.strip().startswith("Base + Rider Total"))
        amount = sheet.getCellRangeByName(f"I{row}")
        return None if amount.getError() else f"{amount.Value:.6f}"

    for key, (sheet_name, title, (low, high)) in SCHEDULES.items():
        sheet = doc.Sheets.getByName(sheet_name)
        cell = lambda ref: sheet.getCellRangeByName(ref)
        labels = {row: cell(f"A{row}").String.strip() for row in range(20, 60)}
        total_row = next(r for r, t in labels.items() if t.startswith("Base + Rider Total"))
        first_row = next(r for r, t in labels.items() if "Service Charge" in t)
        answers = []
        for n, usage in enumerate(cases(key, low, high)):
            enter(usage)
            errors = [r for r in range(first_row, total_row + 1) if cell(f"I{r}").getError()]
            if errors:
                sys.exit(f"{key} case {n}: calculator error in rows {errors}")
            lines = [{"label": labels[r], "amount": f"{cell(f'I{r}').Value:.6f}"} for r in range(first_row, total_row)
                     if labels[r] and not labels[r].startswith(("Base Charges", "Riders")) and cell(f"I{r}").String.strip()]
            pf = entry.getCellRangeByName("E26").Value
            # The calculator's "metered demand" cell is the on-peak one. Bills state both, by name.
            shown = {k: str(v) for k, v in usage.items() if k != "kvarh"} | {"kw": str(max(usage["kw"], usage["off_peak_kw"])), "on_peak_kw": str(usage["kw"]), "kwh": str(usage["on_peak_kwh"] + usage["off_peak_kwh"]), "power_factor": f"{pf:.3f}"}
            answer = {"id": f"{key}-{n:02d}", "usage": shown, "lines": lines, "total": f"{cell(f'I{total_row}').Value:.6f}"}
            # What the calculator says when someone makes a mistake. Only the benchmark reads these.
            answer["mistakes"] = {"wrongSchedule": {"used": NEIGHBOUR[key], "total": total_of(NEIGHBOUR[key])}}
            if n % 2 == 1:
                enter(usage | {k: usage[k] * 2 for k in ("on_peak_kwh", "off_peak_kwh")})
                answer["mistakes"]["energyTwice"] = {"total": total_of(key)}
                enter(usage | {"kw": usage["prior_peak_demand"] or usage["kw"]})
                answer["mistakes"]["oldPeak"] = {"total": total_of(key)}
            answers.append(answer)
        result[key] = {"title": title, "sheet": sheet_name.strip(), "cases": answers}
    doc.close(True)
    json.dump({"source": SOURCE, "sha256": SHA256, "amount": "Base charges plus riders, before the prompt payment discount, franchise fee and sales tax",
               "schedules": result}, open(out, "w"), indent=1)
    print({k: len(v["cases"]) for k, v in result.items()})
finally:
    office.terminate()
