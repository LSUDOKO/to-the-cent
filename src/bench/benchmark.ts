import type { HeldOutBill, Schedule } from "@/sources/kingsport";
import { FormulaError } from "@/tariff/formula";
import { type Amount, D, matchesToTheCent, toCents } from "@/tariff/money";
import { type Program, price } from "@/tariff/program";

/** A program to judge with, or null when the approach gives no answer for this schedule. */
export type Judge = (schedule: string) => Program | null;

export interface PricingScore {
  right: number;
  wrong: number;
  noAnswer: number;
}
export interface AuditScore {
  wrongBills: number;
  caught: number;
  /** Of the caught bills, how many claims ask for exactly the right amount. */
  rightAmount: number;
  rightBills: number;
  accused: number;
  noAnswer: number;
}

const MISTAKES = ["wrongSchedule", "energyTwice", "oldPeak", "riderTwice", "swappedDigits"] as const;
export type Mistake = (typeof MISTAKES)[number];
export interface AuditBill {
  schedule: string;
  bill: HeldOutBill;
  billed: Amount;
  mistake: Mistake | null;
}

const isRider = (label: string): boolean => /rider|reliability/i.test(label);

function swapDigits(total: Amount): Amount | null {
  const digits = total.toFixed(2);
  for (let at = 0; at < digits.length - 1; at++) {
    const [a = "", b = ""] = [digits[at], digits[at + 1]];
    if (a !== b && a !== "." && b !== "." && b !== "0")
      return new D(digits.slice(0, at) + b + a + digits.slice(at + 2));
  }
  return null;
}

function mistaken(bill: HeldOutBill, mistake: Mistake): Amount | null {
  switch (mistake) {
    case "wrongSchedule":
      return new D(bill.mistakes.wrongSchedule.total);
    case "energyTwice":
    case "oldPeak": {
      const made = bill.mistakes[mistake];
      return made ? new D(made.total) : null;
    }
    case "riderTwice":
      return bill.total.plus(D.max(...bill.lines.filter(({ label }) => isRider(label)).map(({ amount }) => amount)));
    case "swappedDigits":
      return swapDigits(bill.total);
    default: {
      const unknown: never = mistake;
      return unknown;
    }
  }
}

/** Every second held-out bill gets one mistake, taking the five in turn. */
export function auditBills(schedules: readonly Schedule[]): AuditBill[] {
  let turn = 0;
  return schedules.flatMap(({ id, heldOut }) =>
    heldOut.map((bill, index): AuditBill => {
      const correct = { schedule: id, bill, billed: toCents(bill.total), mistake: null };
      if (index % 2 === 0) return correct;
      for (let tries = 0; tries < MISTAKES.length; tries++) {
        const mistake = MISTAKES[turn++ % MISTAKES.length];
        const billed = mistake && mistaken(bill, mistake);
        if (mistake && billed && !matchesToTheCent(billed, bill.total)) {
          return { ...correct, billed: toCents(billed), mistake };
        }
      }
      return correct;
    }),
  );
}

function priceOf(program: Program, bill: HeldOutBill): Amount | null {
  try {
    return price(program, bill.usage).total;
  } catch (error) {
    if (error instanceof FormulaError) return null;
    throw error;
  }
}

/** A program that cannot run on a bill has still been used, so its answer is wrong, not missing. */
export function scorePricing(
  schedules: readonly Schedule[],
  judge: Judge,
  keep: (bill: HeldOutBill) => boolean,
): PricingScore {
  const score: PricingScore = { right: 0, wrong: 0, noAnswer: 0 };
  for (const { id, heldOut } of schedules) {
    const program = judge(id);
    for (const bill of heldOut.filter(keep)) {
      if (!program) {
        score.noAnswer++;
        continue;
      }
      const ours = priceOf(program, bill);
      if (ours && matchesToTheCent(ours, bill.total)) score.right++;
      else score.wrong++;
    }
  }
  return score;
}

export function scoreAudit(bills: readonly AuditBill[], judge: Judge): AuditScore {
  const score: AuditScore = { wrongBills: 0, caught: 0, rightAmount: 0, rightBills: 0, accused: 0, noAnswer: 0 };
  for (const { schedule, bill, billed, mistake } of bills) {
    if (mistake) score.wrongBills++;
    else score.rightBills++;
    const program = judge(schedule);
    if (!program) {
      score.noAnswer++;
      continue;
    }
    const ours = priceOf(program, bill);
    const flagged = !ours || !matchesToTheCent(ours, billed);
    if (!flagged) continue;
    if (!mistake) {
      score.accused++;
      continue;
    }
    score.caught++;
    if (ours && matchesToTheCent(ours, bill.total)) score.rightAmount++;
  }
  return score;
}

export const hasWholeDemand = ({ usage }: HeldOutBill): boolean =>
  new D(usage.kw ?? 0).isInteger() && new D(usage.on_peak_kw ?? 0).isInteger();
