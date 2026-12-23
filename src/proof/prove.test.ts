import { describe, expect, it } from "bun:test";
import type { Vendor } from "@/models/types";
import type { CheckedReading } from "@/readers/read";
import type { WorkedExample } from "@/sources/kingsport";
import { D } from "@/tariff/money";
import { compile, price, type Reading } from "@/tariff/program";
import { prove } from "./prove";

const cites = [{ page: 1, quote: "any" }];
function reading(vendor: Vendor, demand: string): CheckedReading {
  const raw: Reading = {
    quantities: [{ name: "billing_kw", label: "Billing demand", formula: demand, cites }],
    charges: [{ part: "base", name: "demand", label: "Demand", formula: "billing_kw * 3.54", cites }],
    minimum: [],
  };
  return { vendor, firstAnswer: raw, reading: raw, program: compile("test", raw), pages: [1], calls: [] };
}

/** Answers worked out by hand from the rule in the comment, not by the code under test. */
const answers = (rows: [kw: string, total: string][]): WorkedExample[] =>
  rows.map(([kw, total], index) => ({
    id: `case-${index}`,
    usage: { kw, contract_demand: "100" },
    lines: [],
    total: new D(total),
  }));
// Demand below 6 kW is billed as 6 kW, at $3.54 per kW.
const floorOfSix = answers([
  ["0", "21.24"],
  ["3", "21.24"],
  ["6", "21.24"],
  ["7", "24.78"],
  ["20", "70.80"],
  ["45", "159.30"],
  ["80", "283.20"],
  ["110", "389.40"],
]);

describe("prove", () => {
  it("proves two vendors that agree with every outside answer", () => {
    const verdict = prove(reading("openai", "max(kw, 6)"), reading("anthropic", "if(kw < 6, 6, kw)"), floorOfSix);
    expect(verdict).toMatchObject({
      kind: "proven",
      record: { readers: ["openai", "anthropic"], examplesMatched: 8, unwritten: null },
    });
  });
  it("reports the bill that splits two readings", () => {
    expect(prove(reading("openai", "max(kw, 6)"), reading("anthropic", "kw"), floorOfSix)).toMatchObject({
      kind: "split",
      split: { usage: { kw: "0" } },
    });
  });
  it("does not accept two vendors that share one mistake", () => {
    const mistake = "max(kw, 6, contract_demand)";
    const verdict = prove(reading("openai", mistake), reading("anthropic", mistake), floorOfSix);
    expect(verdict).toMatchObject({
      kind: "contradicted",
      count: 7,
      outOf: 8,
      simplest: { example: { id: "case-0" } },
    });
  });
  it("finds rounding that the price book never states", () => {
    const fractional = answers([
      ["29.5", "106.20"],
      ["12.4", "42.48"],
      ["50.6", "180.54"],
    ]);
    const verdict = prove(reading("openai", "max(kw, 6)"), reading("anthropic", "max(6, kw)"), [
      ...floorOfSix,
      ...fractional,
    ]);
    expect(verdict).toMatchObject({ kind: "proven", record: { unwritten: { input: "kw", mode: "nearest" } } });
    if (verdict.kind === "proven") expect(price(verdict.program, { kw: "29.5" }).total.toString()).toBe("106.2");
  });
  it("does not guess when two rounding rules both fit", () => {
    const ambiguous = answers([["29.8", "106.20"]]);
    expect(
      prove(reading("openai", "max(kw, 6)"), reading("anthropic", "max(6, kw)"), [...floorOfSix, ...ambiguous]).kind,
    ).toBe("contradicted");
  });
  it("refuses one vendor twice, and refuses thin evidence", () => {
    expect(() => prove(reading("openai", "kw"), reading("openai", "kw"), floorOfSix)).toThrow(/different vendors/);
    expect(() => prove(reading("openai", "kw"), reading("google", "kw"), floorOfSix.slice(0, 3))).toThrow(/at least 8/);
  });
});
