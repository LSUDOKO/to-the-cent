import { type Expr, walk } from "@/tariff/formula";
import { type Amount, D, matchesToTheCent } from "@/tariff/money";
import { type Program, price, type Usage, type UsageName } from "@/tariff/program";

/** The smallest bill found on which two readings of the same schedule give different totals. */
export interface SplittingBill {
  usage: Usage;
  totals: [Amount, Amount];
}

const MOST_TRIES = 60_000;
const ORDINARY: Record<UsageName, string[]> = {
  kwh: ["0", "1", "1000", "20000"],
  on_peak_kwh: ["0", "1000"],
  off_peak_kwh: ["0", "1000"],
  kw: ["0", "1", "50", "1000"],
  on_peak_kw: ["0", "1", "50", "1000"],
  off_peak_kw: ["0", "50", "2000"],
  kvar: ["0", "100", "5000"],
  power_factor: ["1", "0.8"],
  contract_demand: ["0", "100", "5000"],
  prior_peak_demand: ["0", "100", "5000"],
};

function numbersIn(program: Program): Amount[] {
  const found: Amount[] = [];
  const steps = [...program.quantities, ...program.charges, ...(program.minimum ? [program.minimum] : [])];
  const visit = (node: Expr) => {
    if (node.op === "num" && node.value.gte(2)) found.push(node.value);
  };
  for (const { expr } of steps) walk(expr, visit);
  return found;
}

/** Billing rules change at the numbers written in them, so try each one and its neighbours. */
function candidates(name: UsageName, landmarks: readonly Amount[]): string[] {
  if (name === "power_factor") return ORDINARY.power_factor;
  const edges = landmarks.flatMap((edge) => [edge.minus(1), edge, edge.plus(1)]);
  return [...new Set([...ORDINARY[name], ...edges.map((edge) => edge.toDecimalPlaces(0).toString())])];
}

const byTheHour = (needs: ReadonlySet<UsageName>, unit: "kwh" | "kw"): boolean =>
  needs.has(`on_peak_${unit}`) || needs.has(`off_peak_${unit}`);

/** Keep the bill physically possible: energy adds up over the hours, and demand is the higher of the two peaks. */
function coherent(usage: Usage, needs: ReadonlySet<UsageName>): Usage {
  const bill = { ...usage };
  if (byTheHour(needs, "kwh")) bill.kwh = new D(usage.on_peak_kwh ?? 0).plus(usage.off_peak_kwh ?? 0).toString();
  if (byTheHour(needs, "kw")) bill.kw = D.max(usage.on_peak_kw ?? 0, usage.off_peak_kw ?? 0).toString();
  return bill;
}

export function findSplit(a: Program, b: Program): SplittingBill | null {
  const needs = new Set<UsageName>([...a.needs, ...b.needs]);
  const names = [...needs].filter((name) => !((name === "kwh" || name === "kw") && byTheHour(needs, name)));
  const compare = (raw: Usage): SplittingBill | null => {
    const usage = coherent(raw, needs);
    const totals: [Amount, Amount] = [price(a, usage).total, price(b, usage).total];
    return matchesToTheCent(...totals) ? null : { usage, totals };
  };

  const landmarks = [...new Map([...numbersIn(a), ...numbersIn(b)].map((edge) => [edge.toString(), edge])).values()];
  const options = names.map((name) => candidates(name, landmarks));
  const combinations = options.reduce((product, list) => product * list.length, 1);
  // Visit an even spread when the full grid is too large. A step coprime to the grid size never repeats early.
  let stride = Math.max(1, Math.floor(combinations / MOST_TRIES));
  while (stride > 1 && gcd(stride, combinations) !== 1) stride++;

  for (let visited = 0; visited < Math.min(combinations, MOST_TRIES); visited++) {
    let code = (visited * stride) % combinations;
    const usage: Usage = {};
    names.forEach((name, index) => {
      const list = options[index] ?? [];
      const value = list[code % list.length];
      if (value !== undefined) usage[name] = value;
      code = Math.floor(code / list.length);
    });
    const split = compare(usage);
    if (split) return shrink(split, names, compare);
  }
  return null;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Make each input as small as it can be while the two readings still disagree. */
function shrink(
  start: SplittingBill,
  names: readonly UsageName[],
  compare: (usage: Usage) => SplittingBill | null,
): SplittingBill {
  let best = start;
  for (let improved = true; improved; ) {
    improved = false;
    for (const name of names) {
      const current = new D(best.usage[name] ?? 0);
      const smaller =
        name === "power_factor" ? ["1"] : ["0", current.div(2).floor().toString(), current.minus(1).toString()];
      for (const value of smaller) {
        const better = name === "power_factor" ? !current.eq(1) : new D(value).gte(0) && new D(value).lt(current);
        const split = better ? compare({ ...best.usage, [name]: value }) : null;
        if (split) {
          best = split;
          improved = true;
          break;
        }
      }
    }
  }
  return best;
}
