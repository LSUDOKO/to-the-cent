import type { Schedule } from "@/sources/kingsport";
import type { Usage, UsageName } from "@/tariff/program";

export type Fields = Readonly<Record<string, string | undefined>>;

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

/** What the form needs to know about a rate schedule. Plain data, so a page can hand it to the browser. */
export interface ExampleBill {
  id: string;
  usage: Usage;
  billed: string;
}

/** A held-out bill with the amount the utility's calculator gives on the wrong schedule. */
export function exampleOf({ id, heldOut }: Schedule): ExampleBill {
  const example = heldOut[4];
  if (!example) throw new Error(`${id} has no example bill`);
  return { id, usage: example.usage, billed: Number(example.mistakes.wrongSchedule.total).toFixed(2) };
}

/**
 * A bill that no common mistake explains: the service charge is the price from the next column of
 * page 50, $216.28 instead of $69.28. Code has to try every number in the price book to find that.
 */
export const WRONG_COLUMN = {
  filledFor: "mgs-secondary",
  schedule: "mgs-secondary",
  kw: "32",
  kwh: "8320",
  billed: "1498.85",
} satisfies Fields;

/** Read the form, or fill it with an example: a bill worked out on the wrong rate schedule. */
export function readBillForm(
  fields: Fields,
  example: ExampleBill,
  needs: readonly UsageName[],
  known: readonly UsageName[],
): BillForm {
  // Numbers typed for another schedule are not carried over, because each schedule needs different ones.
  const submitted = fields.filledFor === example.id;
  const field = (name: UsageName, optional: boolean): Field => {
    const value = (submitted ? fields[name] : example.usage[name])?.trim() ?? "";
    const problem = QUANTITY.test(value) || (optional && value === "") ? null : "Enter a number, such as 125 or 88.5";
    return { name, label: LABELS[name], value, problem };
  };
  const inputs = needs.map((name) => field(name, false));
  const others = known.filter((name) => !needs.includes(name)).map((name) => field(name, true));
  const all = [...inputs, ...others];
  const billed = (submitted ? fields.billed : example.billed)?.trim().replace(/[$,]/g, "") ?? "";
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
