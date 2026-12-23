import type { Schedule } from "@/sources/kingsport";
import type { Usage, UsageName } from "@/tariff/program";

export type Fields = Record<string, string | string[] | undefined>;

const QUANTITY = /^\d{1,9}(\.\d{1,4})?$/;
const MONEY = /^\d{1,9}(\.\d{1,2})?$/;
const LABELS: Record<UsageName, string> = {
  kwh: "Energy, kWh",
  on_peak_kwh: "On-peak energy, kWh",
  off_peak_kwh: "Off-peak energy, kWh",
  kw: "Highest demand, kW",
  on_peak_kw: "Highest on-peak demand, kW",
  off_peak_kw: "Highest off-peak demand, kW",
  kvar: "Reactive demand, kVAR",
  power_factor: "Power factor",
  contract_demand: "Contract demand, kW or kVA",
  prior_peak_demand: "Highest demand of the past 11 months",
};

interface Field {
  name: UsageName;
  label: string;
  value: string;
  problem: string | null;
}

export interface BillForm {
  usage: Usage;
  billed: string;
  /** What this rate schedule needs. */
  inputs: Field[];
  /** Optional readings that only other schedules need. They let a case test whether one of those was used. */
  others: Field[];
  billedProblem: string | null;
  valid: boolean;
}

const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);

/** Read the form, or fill it with an example: a bill worked out on the wrong rate schedule. */
export function readBillForm(
  fields: Fields,
  schedule: Schedule,
  needs: readonly UsageName[],
  known: readonly UsageName[],
): BillForm {
  const example = schedule.heldOut[4];
  // Numbers typed for another schedule are not carried over, because each schedule needs different ones.
  const submitted = one(fields.filledFor) === schedule.id;
  const field = (name: UsageName, optional: boolean): Field => {
    const value = (submitted ? one(fields[name]) : example?.usage[name])?.trim() ?? "";
    const problem = QUANTITY.test(value) || (optional && value === "") ? null : "Enter a number, such as 125 or 88.5";
    return { name, label: LABELS[name], value, problem };
  };
  const inputs = needs.map((name) => field(name, false));
  const others = known.filter((name) => !needs.includes(name)).map((name) => field(name, true));
  const all = [...inputs, ...others];
  const wrong = Number(example?.mistakes.wrongSchedule.total ?? 0).toFixed(2);
  const billed = (submitted ? one(fields.billed) : wrong)?.trim().replace(/[$,]/g, "") ?? "";
  const billedProblem = MONEY.test(billed) ? null : "Enter the amount in dollars, such as 1579.23";
  return {
    usage: Object.fromEntries(all.filter(({ value }) => value !== "").map(({ name, value }) => [name, value])),
    billed,
    inputs,
    others,
    billedProblem,
    valid: billedProblem === null && all.every(({ problem }) => problem === null),
  };
}
