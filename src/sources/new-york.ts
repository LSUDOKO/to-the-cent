import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import type { EnergyCharge, PublishedPrice } from "@/replay/triage";

const FOLDER = new URL("../../data/new-york/", import.meta.url);
const Quantity = z.string().regex(/^\d+(\.\d+)?$/);
const PricesFile = z.object({
  published: z.array(
    z.object({ year: z.string().length(4), class: z.string(), season: z.enum(["summer", "winter"]), mills: Quantity }),
  ),
});
const Row = z.tuple([z.string().regex(/^\d{4}-\d{2}$/), z.string(), Quantity, Quantity, z.string(), z.string()]);

export async function loadNewYorkPrices(): Promise<PublishedPrice[]> {
  const file = PricesFile.parse(JSON.parse(await readFile(new URL("prices.json", FOLDER), "utf8")));
  return file.published.map(({ class: serviceClass, ...price }) => ({ ...price, serviceClass }));
}

export async function loadNewYorkCharges(): Promise<EnergyCharge[]> {
  const text = gunzipSync(await readFile(new URL("bills.csv.gz", FOLDER))).toString("utf8");
  return text
    .trimEnd()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [month, serviceClass, kwh, charge, estimated, billId] = Row.parse(line.split(","));
      return { month, serviceClass, kwh, charge, estimated: estimated === "Y", billId };
    });
}
