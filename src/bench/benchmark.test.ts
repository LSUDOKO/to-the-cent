import { expect, it } from "bun:test";
import type { HeldOutBill, Schedule } from "@/sources/kingsport";
import { D } from "@/tariff/money";
import { compile } from "@/tariff/program";
import { auditBills, scoreAudit, scorePricing } from "./benchmark";

/** Ten bills at $2 per kW plus a $5 rider. */
const heldOut = Array.from({ length: 10 }, (_, index): HeldOutBill => {
  const kw = 21 + index;
  return {
    id: String(index),
    usage: { kw: String(kw) },
    lines: [
      { label: "Demand Charge", amount: new D(kw * 2) },
      { label: "Storm Rider", amount: new D(5) },
    ],
    total: new D(kw * 2 + 5),
    mistakes: { wrongSchedule: { used: "b", total: "999" }, energyTwice: { total: String(kw * 2 + 5) } },
  };
});
const schedules: Schedule[] = [{ id: "a", title: "A", calibration: [], heldOut }];
const program = (perKw: number) => {
  const cites = [{ page: 1, quote: "any" }];
  return compile("a", {
    quantities: [],
    charges: [{ name: "all", label: "All", formula: `kw * ${perKw} + 5`, cites, part: "base" }],
    minimum: [],
  });
};

it("plants one mistake in every second bill and skips a mistake that changes nothing", () => {
  const bills = auditBills(schedules);
  expect(bills.filter(({ mistake }) => mistake).map(({ mistake }) => mistake)).toEqual([
    "wrongSchedule",
    "riderTwice",
    "swappedDigits",
    "wrongSchedule",
    "riderTwice",
  ]);
  expect(bills[3]?.billed.toString()).toBe("58"); // 24 kW: 53 with the $5 rider, 58 with it twice.
});

it("counts a right program, a wrong program and no program apart", () => {
  const bills = auditBills(schedules);
  expect(scoreAudit(bills, () => program(2))).toEqual({
    wrongBills: 5,
    caught: 5,
    rightAmount: 5,
    rightBills: 5,
    accused: 0,
    noAnswer: 0,
  });
  expect(scoreAudit(bills, () => program(3))).toMatchObject({ caught: 5, rightAmount: 0, accused: 5 });
  expect(scoreAudit(bills, () => null)).toMatchObject({ caught: 0, accused: 0, noAnswer: 10 });
  expect(
    scorePricing(
      schedules,
      () => program(2),
      () => true,
    ),
  ).toEqual({ right: 10, wrong: 0, noAnswer: 0 });
});
