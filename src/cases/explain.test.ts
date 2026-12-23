import { describe, expect, it } from "bun:test";
import { openPublished } from "@/api/published";
import published from "@/api/published.json";
import { loadKingsportSchedules } from "@/sources/kingsport";
import { D } from "@/tariff/money";
import { price } from "@/tariff/program";
import { exampleOf, readBillForm } from "@/web/bill-form";
import type { Bill } from "./case";
import { explain, mistakesFor } from "./explain";

const { programs } = openPublished(published);
const known = [...new Set([...programs.values()].flatMap(({ needs }) => needs))];
const bill = (schedule: string, usage: Bill["usage"], tooHigh: string): Bill => {
  const program = programs.get(schedule);
  if (!program) throw new Error(`${schedule} is not proven`);
  const billed = price(program, usage).total.plus(tooHigh).toString();
  return { account: "x", schedule, month: "2026-11", usage, billed, estimated: false };
};

describe("explaining a wrong bill", () => {
  it("finds one wrong price or quantity anywhere in the real price book", () => {
    const found = (tooHigh: string) =>
      explain(bill("mgs-secondary", { kw: "32", kwh: "8320" }, tooHigh), programs).causes.map((cause) =>
        cause.kind === "wrong-formula" ? `${cause.step} = ${cause.used}` : cause.kind,
      );
    expect(found("147")).toEqual(["service_charge = 216.28"]); // The primary voltage column.
    expect(found("6.528")).toContain("fuel_purchased_power_excess = 0.09573 * excess_kwh"); // The row above.
    expect(found("66.0096")).toEqual(["energy_charge_first_block = 0.03438 * kwh"]); // No block limit.
  });

  /**
   * The control. These amounts come from no mistake at all, so every explanation is an accident. With
   * free arithmetic on the same printed numbers, Codex "explained" 3 of 4 such amounts.
   */
  it("almost never explains an amount that was made up", async () => {
    const schedules = (await loadKingsportSchedules()).filter(({ id }) => programs.has(id));
    let explained = 0;
    for (const schedule of schedules) {
      const { usage } = readBillForm({}, exampleOf(schedule), programs.get(schedule.id)?.needs ?? [], known);
      const example = bill(schedule.id, usage, "0");
      const totals = new Set(
        mistakesFor(example, programs).flatMap((some) => some.map(({ total }) => total.toFixed(2))),
      );
      // 2,000 amounts for each schedule, spread evenly from 2% to 82% above the right total.
      for (let index = 1; index <= 2000; index++)
        if (totals.has(new D(example.billed).times(1.02 + ((index * 0.6180339887) % 0.8)).toFixed(2))) explained++;
    }
    process.stdout.write(`${explained} of ${schedules.length * 2000} made-up amounts explained by accident\n`);
    expect(explained).toBeLessThan(schedules.length * 2000 * 0.005);
  });
});
