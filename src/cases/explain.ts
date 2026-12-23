import type { ProvenProgram } from "@/proof/prove";
import { numbersIn } from "@/tariff/citations";
import { type Expr, FormulaError, parseFormula } from "@/tariff/formula";
import { type Amount, D, matchesToTheCent } from "@/tariff/money";
import { type Program, price, type Usage, type UsageName } from "@/tariff/program";
import type { Bill, Cause, Of } from "./case";

export type ProvenPrograms = ReadonlyMap<string, ProvenProgram>;

/** One mistake, and the total that a bill with this mistake would show. */
interface Mistake {
  cause: Cause;
  total: Amount;
}

function mistake(cause: Cause, program: Program, usage: Usage): Mistake[] {
  try {
    return [{ cause, total: price(program, usage).total }];
  } catch (error) {
    if (error instanceof FormulaError) return []; // The bill lacks an input this needs, or it divides by zero.
    throw error;
  }
}

const isDemand = (name: UsageName): boolean => name === "kw" || name === "on_peak_kw";
const isMetered = (name: UsageName): boolean => name !== "power_factor" && name !== "prior_peak_demand";

/** Every metered reading of the bill with the wrong readings that `guess` proposes for it. */
const misreadings = (
  { usage }: Bill,
  own: ProvenProgram,
  guess: (metered: string, input: UsageName) => [string | undefined, string][],
): Mistake[] =>
  own.needs.filter(isMetered).flatMap((input) => {
    const metered = usage[input];
    if (metered === undefined) return [];
    return guess(metered, input).flatMap(([used, why]) =>
      used === undefined || used === metered
        ? []
        : mistake({ kind: "wrong-input", input, used, metered, why }, own, { ...usage, [input]: used }),
    );
  });

/** Mistakes that utilities have made before. */
function commonMistakes(bill: Bill, programs: ProvenPrograms, own: ProvenProgram): Mistake[] {
  const { usage } = bill;
  const schedules = [...programs].flatMap(([id, program]) =>
    id === bill.schedule ? [] : mistake({ kind: "wrong-schedule", used: program.schedule }, program, usage),
  );
  const readings = misreadings(bill, own, (metered, input) => [
    [new D(metered).times(10).toString(), "The meter multiplier was applied ten times over"],
    [new D(metered).times(2).toString(), "The reading was counted twice"],
    [isDemand(input) ? usage.prior_peak_demand : undefined, "Last season's peak demand was not reset"],
    [isDemand(input) ? usage.contract_demand : undefined, "Contract demand was billed instead of metered demand"],
  ]);
  return [...schedules, ...readings];
}

/** A reading with one digit misread, or with two neighbouring digits in the wrong order. */
function slips(reading: string): [string, string][] {
  const digits = [...reading];
  return digits.flatMap((digit, at): [string, string][] => {
    if (!/\d/.test(digit)) return [];
    const others = [..."0123456789"].filter((other) => other !== digit);
    const misread = others.map((other): [string, string] => [
      digits.with(at, other).join(""),
      "One digit of the reading is different",
    ]);
    const next = digits[at + 1];
    if (next === undefined || next === digit || !/\d/.test(next)) return misread;
    const swapped = digits
      .with(at, next)
      .with(at + 1, digit)
      .join("");
    return [...misread, [swapped, "Two digits of the reading are swapped"]];
  });
}

/**
 * Every formula with exactly one thing replaced: a number by another number that the price book prints,
 * or a quantity by another quantity. Whoever may combine several numbers can reach any total, and a
 * strong model does so. With one replacement there are a few hundred totals, so code tries them all.
 */
function replacements({ quantities, charges, needs }: ProvenProgram): Extract<Cause, { kind: "wrong-formula" }>[] {
  const steps = [...quantities, ...charges];
  const printed = new Map(
    steps
      .flatMap(({ cites }) => cites)
      .flatMap(({ page, quote }) => numbersIn(quote).map((number): [string, number] => [number.toString(), page])),
  );
  const names = [...needs, ...quantities.map(({ name }) => name)];
  return steps.flatMap(({ name: step, formula: proven }) =>
    [...proven.matchAll(/\d+(?:\.\d+)?|[a-z][a-z0-9_]*/g)].flatMap(({ 0: token, index }) => {
      const replaced = (by: string, why: string) => {
        const used = proven.slice(0, index) + by + proven.slice(index + token.length);
        return { kind: "wrong-formula", step, used, proven, why } as const;
      };
      if (names.includes(token))
        return names
          .filter((name) => name !== token && name !== step)
          .map((name) => replaced(name, `It uses ${name} where the price book says ${token}`));
      // 0 and 1 are structure, and a word that is no quantity is a function.
      if (!/^\d/.test(token) || token === "0" || token === "1") return [];
      const inCents = !printed.has(new D(token).toString());
      return [...printed].flatMap(([number, page]) => {
        const by = inCents ? new D(number).div(100) : new D(number);
        return by.eq(token) ? [] : [replaced(by.toFixed(), `The price book prints ${number} on page ${page}`)];
      });
    }),
  );
}

/** Slips that are possible but rarer, so they count only when no common mistake fits. */
function slipsOfTheHand(bill: Bill, own: ProvenProgram): Mistake[] {
  const charges = own.charges.flatMap(({ name: step, formula: proven }): Cause[] => [
    { kind: "wrong-formula", step, used: "0", proven, why: "The charge is missing" },
    { kind: "wrong-formula", step, used: `2 * (${proven})`, proven, why: "The charge was added twice" },
  ]);
  return [
    ...misreadings(bill, own, slips),
    ...[...charges, ...replacements(own)].flatMap((cause) =>
      cause.kind === "wrong-formula" ? mistake(cause, withFormula(own, cause.step, cause.used), bill.usage) : [],
    ),
  ];
}

function withFormula(program: Program, step: string, formula: string): Program {
  const swap = <T extends { name: string; expr: Expr }>(list: T[]): T[] =>
    list.map((item) => (item.name === step ? { ...item, expr: parseFormula(formula) } : item));
  return { ...program, quantities: swap(program.quantities), charges: swap(program.charges) };
}

/** All single mistakes that code can make with this bill, the common ones first. */
export function mistakesFor(bill: Bill, programs: ProvenPrograms): Mistake[][] {
  const own = programs.get(bill.schedule);
  if (!own) throw new Error(`No proven program for ${bill.schedule}`);
  return [commonMistakes(bill, programs, own), slipsOfTheHand(bill, own)];
}

/** Every cause returned here gives the billed amount to the cent. Several may fit, and all are kept. */
export function explain(bill: Bill, programs: ProvenPrograms): Of<"explained"> {
  let tried = 0;
  for (const mistakes of mistakesFor(bill, programs)) {
    tried += mistakes.length;
    const fitting = mistakes.filter(({ total }) => matchesToTheCent(total, new D(bill.billed)));
    if (fitting.length > 0) return { type: "explained", causes: fitting.map(({ cause }) => cause), tried };
  }
  return { type: "explained", causes: [], tried };
}
