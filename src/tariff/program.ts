import { z } from "zod";
import { type Expr, evaluate, FormulaError, parseFormula, walk } from "./formula";
import { type Amount, D, toCents, ZERO } from "./money";

/** What a meter and an account can tell us. A reading may use these names and no others. */
export const USAGE_NAMES = {
  kwh: "total energy used in the month, in kWh",
  on_peak_kwh: "energy used in on-peak hours, in kWh",
  off_peak_kwh: "energy used in off-peak hours, in kWh",
  kw: "highest metered demand in the month, at any hour, in kW",
  on_peak_kw: "highest metered demand in on-peak hours, in kW",
  off_peak_kw: "highest metered demand in off-peak hours, in kW",
  kvar: "highest metered lagging reactive demand, in kVAR",
  power_factor: "average monthly power factor, from 0 to 1",
  contract_demand: "contracted capacity, in kW or kVA as the schedule states (0 if none)",
  prior_peak_demand: "highest billing demand of the past 11 months, in kW or kVA (0 if none)",
} as const;
export type UsageName = keyof typeof USAGE_NAMES;
export type Usage = Partial<Record<UsageName, string>>;
const isUsageName = (name: string): name is UsageName => Object.hasOwn(USAGE_NAMES, name);

const Citation = z.object({ page: z.number().int().positive(), quote: z.string().min(3).max(400) });
export type Citation = z.infer<typeof Citation>;
const Name = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);
const Step = z.object({
  name: Name,
  label: z.string().min(2).max(120),
  formula: z.string().min(1).max(600),
  cites: z.array(Citation).min(1).max(8),
});

const Charge = Step.extend({
  part: z.enum(["base", "rider"]).describe("base: set by the schedule itself. rider: added by a rider or adjustment"),
});

/** What a reader agent returns. Plain data: it becomes a program only through `compile`. */
export const Reading = z.object({
  quantities: z.array(Step).max(8).describe("Billing quantities worked out before any charge, such as billing demand"),
  charges: z.array(Charge).min(1).max(20).describe("One entry per charge line, in dollars"),
  minimum: z.array(Step).max(1).describe("The least the base charges may come to, or an empty list"),
});
export type Reading = z.infer<typeof Reading>;

type CompiledStep = z.infer<typeof Step> & { expr: Expr };
type CompiledCharge = z.infer<typeof Charge> & { expr: Expr };
/** How a utility rounds a meter reading before it bills on it. Price books often leave this out. */
export type RoundingMode = "nearest" | "up" | "down";
const ROUND: Record<RoundingMode, (value: Amount) => Amount> = {
  nearest: (value) => value.toDecimalPlaces(0),
  up: (value) => value.ceil(),
  down: (value) => value.floor(),
};

export interface Program {
  schedule: string;
  quantities: CompiledStep[];
  charges: CompiledCharge[];
  minimum: CompiledStep | null;
  /** Usage names the formulas read, so a missing input is an error and never a silent zero. */
  needs: UsageName[];
  /** Set only by the proof gate, when the utility's own answers show rounding the book never states. */
  rounding: Partial<Record<UsageName, RoundingMode>>;
}

export function compile(schedule: string, reading: Reading): Program {
  const known = new Set<string>();
  const needs = new Set<UsageName>();
  const step = <T extends z.infer<typeof Step>>(raw: T, register: boolean): T & { expr: Expr } => {
    const expr = parseFormula(raw.formula);
    walk(expr, (node) => {
      if (node.op !== "name" || known.has(node.name)) return;
      if (!isUsageName(node.name)) throw new FormulaError(`"${raw.name}" uses unknown quantity "${node.name}"`);
      needs.add(node.name);
    });
    if (register) {
      if (known.has(raw.name) || isUsageName(raw.name))
        throw new FormulaError(`Quantity "${raw.name}" is defined twice`);
      known.add(raw.name);
    }
    return { ...raw, expr };
  };
  const quantities = reading.quantities.map((raw) => step(raw, true));
  const charges = reading.charges.map((raw) => step(raw, false));
  if (new Set(charges.map((charge) => charge.name)).size !== charges.length)
    throw new FormulaError("Two charges share a name");
  const minimum = reading.minimum[0] ? step(reading.minimum[0], false) : null;
  return { schedule, quantities, charges, minimum, needs: [...needs], rounding: {} };
}

/** A worked-out value together with the formula and the quotes behind it. */
export interface PricedLine {
  name: string;
  label: string;
  formula: string;
  cites: Citation[];
  amount: Amount;
}
export interface PricedBill {
  quantities: PricedLine[];
  lines: PricedLine[];
  total: Amount;
}

export function price(program: Program, usage: Usage): PricedBill {
  const names = new Map<string, Amount>();
  for (const name of program.needs) {
    const value = usage[name];
    if (value === undefined)
      throw new FormulaError(`${program.schedule} needs "${name}", which this bill does not have`);
    const mode = program.rounding[name];
    names.set(name, mode ? ROUND[mode](new D(value)) : new D(value));
  }
  const quantities = program.quantities.map(({ expr, ...step }) => {
    const amount = evaluate(expr, names);
    names.set(step.name, amount);
    return { ...step, amount };
  });
  const charge = ({ name, label, formula, cites, expr }: CompiledStep): PricedLine => ({
    name,
    label,
    formula,
    cites,
    amount: toCents(evaluate(expr, names)),
  });
  const base = program.charges.filter(({ part }) => part === "base").map(charge);
  const riders = program.charges.filter(({ part }) => part === "rider").map(charge);
  if (program.minimum) {
    // The minimum covers the schedule's own charges. Riders are added on top of it.
    const minimum = charge(program.minimum);
    const shortfall = minimum.amount.minus(sum(base));
    if (shortfall.gt(0)) base.push({ ...minimum, label: `${minimum.label} (added to reach it)`, amount: shortfall });
  }
  const lines = [...base, ...riders];
  return { quantities, lines, total: sum(lines) };
}

const sum = (lines: readonly { amount: Amount }[]): Amount =>
  lines.reduce((total, { amount }) => total.plus(amount), ZERO);
