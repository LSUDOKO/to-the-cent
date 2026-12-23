import { describe, expect, it } from "bun:test";
import { loadNewYorkCharges, loadNewYorkPrices } from "@/sources/new-york";
import { D } from "@/tariff/money";
import { type EnergyCharge, type PublishedPrice, triage } from "./triage";

const published: PublishedPrice[] = [
  { year: "2022", serviceClass: "69", season: "winter", mills: "39.53" },
  { year: "2022", serviceClass: "69", season: "summer", mills: "46.71" },
];
const charge = (kwh: number, dollars: string, extra: Partial<EnergyCharge> = {}): EnergyCharge => ({
  billId: `${kwh}`,
  month: "2022-01",
  serviceClass: "69",
  kwh: String(kwh),
  charge: dollars,
  estimated: false,
  ...extra,
});
const at = (mills: string, kwh: number) => charge(kwh, new D(mills).times(kwh).div(1000).toFixed(2));

describe("triage", () => {
  it("matches either season's published price", () => {
    expect(triage([charge(1000, "39.53"), charge(1000, "46.71")], published)).toMatchObject({ checked: 2, matched: 2 });
  });
  it("suspects the price list, not the bills, when many bills agree on one other price", () => {
    const bills = Array.from({ length: 250 }, (_, index) => at("39.83", 10_000 + index * 37));
    const { suspects, investigate } = triage(bills, published);
    expect(suspects).toMatchObject([{ chargedMills: "39.83", bills: 250, nearestPublished: { mills: "39.53" } }]);
    expect(investigate).toHaveLength(0);
  });
  it("does not build a price from a few bills", () => {
    const bills = Array.from({ length: 40 }, (_, index) => at("39.83", 10_000 + index * 37));
    expect(triage(bills, published)).toMatchObject({ suspects: [], unexplained: 40 });
  });
  it("sets one doubled charge aside for a person", () => {
    const { investigate } = triage([charge(1000, "79.06", { estimated: true })], published);
    expect(investigate.map(({ multiple, difference }) => [multiple, difference.toString()])).toEqual([[2, "39.53"]]);
  });
  it("says so when no price was published", () => {
    expect(triage([charge(10, "1.00", { month: "2030-01" })], published)).toMatchObject({
      checked: 0,
      noPublishedPrice: 1,
    });
  });
  it("reproduces the published result on every real charge", async () => {
    const result = triage(await loadNewYorkCharges(), await loadNewYorkPrices());
    expect(result).toMatchObject({ checked: 128_367, matched: 110_884, noPublishedPrice: 0, unexplained: 13_528 });
    expect(result.suspects.map(({ year, chargedMills, bills }) => [year, chargedMills, bills])).toEqual([
      ["2019", "38.34", 1852],
      ["2022", "39.83", 2065],
    ]);
  });
});
