import { describe, expect, it } from "bun:test";
import { compile, price } from "@/tariff/program";
import { findSplit } from "./split";

const cites = [{ page: 1, quote: "any" }];
const program = (charges: string[], quantities: Record<string, string> = {}) =>
  compile("test", {
    quantities: Object.entries(quantities).map(([name, formula]) => ({ name, label: name, formula, cites })),
    charges: charges.map((formula, index) => ({
      part: "base" as const,
      name: `line_${index}`,
      label: "line",
      formula,
      cites,
    })),
    minimum: [],
  });

describe("findSplit", () => {
  it("finds nothing when two formulas mean the same thing", () => {
    const blocks = program(["min(kwh, 600) * 0.03225", "max(kwh - 600, 0) * 0.02076"]);
    const branches = program(["if(kwh <= 600, kwh * 0.03225, 600 * 0.03225 + (kwh - 600) * 0.02076)"]);
    expect(findSplit(blocks, branches)).toBeNull();
  });
  it("finds a floor that only one reader noticed, on a bill with nothing else in it", () => {
    const withFloor = program(["billing_kw * 3.54"], { billing_kw: "max(kw, 6)" });
    const split = findSplit(withFloor, program(["kw * 3.54"]));
    expect(split?.usage).toEqual({ kw: "0" });
    expect(split?.totals.map(String)).toEqual(["21.24", "0"]);
  });
  it("shrinks a wrong block edge to the first kWh where it matters", () => {
    const at600 = program(["min(kwh, 600) * 0.05 + max(kwh - 600, 0) * 0.02"]);
    const at500 = program(["min(kwh, 500) * 0.05 + max(kwh - 500, 0) * 0.02"]);
    const split = findSplit(at600, at500);
    expect(split?.usage).toEqual({ kwh: "501" });
  });
  it("finds a difference that needs two inputs at once", () => {
    const right = program(["min(kwh, 200 * kw) * 0.03", "kw * 1"]);
    const wrong = program(["min(kwh, 220 * kw) * 0.03", "kw * 1"]);
    const split = findSplit(right, wrong);
    if (!split) throw new Error("expected a split");
    expect(split.usage.kw).toBe("1");
    expect(price(right, split.usage).total.eq(price(wrong, split.usage).total)).toBe(false);
  });
  it("keeps on-peak and off-peak energy equal to the total", () => {
    const split = findSplit(program(["on_peak_kwh * 0.04", "kwh * 0.01"]), program(["kwh * 0.05"]));
    expect(Number(split?.usage.on_peak_kwh) + Number(split?.usage.off_peak_kwh)).toBe(Number(split?.usage.kwh));
  });
});
