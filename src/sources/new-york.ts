import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { z } from "zod";
import type { EnergyCharge, PublishedPrice } from "@/replay/triage";

const file = (name: string): string => join(process.cwd(), "data", "new-york", name);
const Quantity = z.string().regex(/^\d+(\.\d+)?$/);
const PricesFile = z.object({
  published: z.array(
    z.object({ year: z.string().length(4), class: z.string(), season: z.enum(["summer", "winter"]), mills: Quantity }),
  ),
});
const Row = z.tuple([z.string().regex(/^\d{4}-\d{2}$/), z.string(), Quantity, Quantity, z.string(), z.string()]);

export async function loadNewYorkPrices(): Promise<PublishedPrice[]> {
  const prices = PricesFile.parse(JSON.parse(await readFile(file("prices.json"), "utf8")));
  return prices.published.map(({ class: serviceClass, ...price }) => ({ ...price, serviceClass }));
}

export async function loadNewYorkCharges(): Promise<EnergyCharge[]> {
  const text = gunzipSync(await readFile(file("bills.csv.gz"))).toString("utf8");
  return text
    .trimEnd()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [month, serviceClass, kwh, charge, estimated, billId] = Row.parse(line.split(","));
      return { month, serviceClass, kwh, charge, estimated: estimated === "Y", billId };
    });
}
