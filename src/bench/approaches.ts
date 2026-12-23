import type { Outcome } from "@/agents/prove-schedule";
import type { Vendor } from "@/models/types";
import type { Schedule } from "@/sources/kingsport";
import { FormulaError } from "@/tariff/formula";
import { compile, type Program } from "@/tariff/program";
import {
  type AuditScore,
  auditBills,
  hasWholeDemand,
  type Judge,
  type PricingScore,
  scoreAudit,
  scorePricing,
} from "./benchmark";

export interface ProvenSchedule {
  schedule: Schedule;
  outcome: Outcome;
}
export interface ApproachResult {
  name: string;
  whole: PricingScore;
  fractional: PricingScore;
  audit: AuditScore;
  /** Only the schedules that To The Cent proved, where nobody disputes the calculator. */
  auditProven: AuditScore;
}

/** A first draft that does not even run was still used, so it scores as wrong and not as missing. */
const NOTHING: Program = { schedule: "none", quantities: [], charges: [], minimum: null, needs: [], rounding: {} };

/** The control: one model's first answer, used as it came. */
const alone =
  (outcomes: ReadonlyMap<string, Outcome>, vendor: Vendor): Judge =>
  (id) => {
    const draft = outcomes.get(id)?.drafts.find((candidate) => candidate.vendor === vendor);
    if (!draft) return null;
    try {
      return compile(id, draft.firstAnswer);
    } catch (error) {
      if (error instanceof FormulaError) return NOTHING;
      throw error;
    }
  };

const gated =
  (outcomes: ReadonlyMap<string, Outcome>): Judge =>
  (id) => {
    const decision = outcomes.get(id)?.decision;
    return decision?.kind === "proven" ? decision.program : null;
  };

export function compareApproaches(entries: readonly ProvenSchedule[]): ApproachResult[] {
  const schedules = entries.map(({ schedule }) => schedule);
  const outcomes = new Map(entries.map(({ schedule, outcome }) => [schedule.id, outcome]));
  const bills = auditBills(schedules);
  const provenBills = bills.filter(({ schedule }) => outcomes.get(schedule)?.decision.kind === "proven");
  const judges: [string, Judge][] = [
    ["Claude alone (claude-opus-5-6)", alone(outcomes, "anthropic")],
    ["Codex alone (gpt-6.3-astra)", alone(outcomes, "openai")],
    ["To The Cent", gated(outcomes)],
  ];
  return judges.map(([name, judge]) => ({
    name,
    whole: scorePricing(schedules, judge, hasWholeDemand),
    fractional: scorePricing(schedules, judge, (bill) => !hasWholeDemand(bill)),
    audit: scoreAudit(bills, judge),
    auditProven: scoreAudit(provenBills, judge),
  }));
}
