import { z } from "zod";
import type { Ask } from "@/models/ask";
import { ModelError, type Vendor } from "@/models/types";
import type { ProvenProgram } from "@/proof/prove";
import { uncitedNumbers } from "@/tariff/citations";
import { type Expr, FormulaError, parseFormula } from "@/tariff/formula";
import { D, dollars, matchesToTheCent } from "@/tariff/money";
import { type Program, price, USAGE_NAMES, type Usage, type UsageName } from "@/tariff/program";
import type { Bill, Cause, Of } from "./case";

export type ProvenPrograms = ReadonlyMap<string, ProvenProgram>;

const reproduces = (program: Program, usage: Usage, billed: string): boolean => {
  try {
    return matchesToTheCent(price(program, usage).total, new D(billed));
  } catch (error) {
    if (error instanceof FormulaError) return false; // The bill lacks an input this program needs.
    throw error;
  }
};

const isDemand = (name: UsageName): boolean => name === "kw" || name === "on_peak_kw";
const isMetered = (name: UsageName): boolean => name !== "power_factor" && name !== "prior_peak_demand";

/** Mistakes that utilities have made before. Checking them costs nothing, so no agent is asked first. */
function knownMistakes(bill: Bill, programs: ProvenPrograms, own: ProvenProgram): Cause[] {
  const wrongSchedule = [...programs]
    .filter(([id, program]) => id !== bill.schedule && reproduces(program, bill.usage, bill.billed))
    .map(([, { schedule: used }]): Cause => ({ kind: "wrong-schedule", used }));

  const wrongInput = own.needs.filter(isMetered).flatMap((input): Cause[] => {
    const metered = bill.usage[input];
    if (metered === undefined) return [];
    const guesses: [string | undefined, string][] = [
      [new D(metered).times(10).toString(), "The meter multiplier was applied ten times over"],
      [new D(metered).times(2).toString(), "The reading was counted twice"],
      [isDemand(input) ? bill.usage.prior_peak_demand : undefined, "Last season's peak demand was not reset"],
      [
        isDemand(input) ? bill.usage.contract_demand : undefined,
        "Contract demand was billed instead of metered demand",
      ],
    ];
    return guesses.flatMap(([used, why]) =>
      used !== undefined && used !== metered && reproduces(own, { ...bill.usage, [input]: used }, bill.billed)
        ? [{ kind: "wrong-input", input, used, metered, why }]
        : [],
    );
  });
  return [...wrongSchedule, ...wrongInput];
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

/** Slips of the hand, tried only when no known mistake fits. Code can try them all, so no agent has to guess. */
function slipsOfTheHand(bill: Bill, own: ProvenProgram): Cause[] {
  const inputs = own.needs.filter(isMetered).flatMap((input): Cause[] => {
    const metered = bill.usage[input];
    if (metered === undefined) return [];
    return slips(metered).flatMap(([used, why]) =>
      reproduces(own, { ...bill.usage, [input]: used }, bill.billed)
        ? [{ kind: "wrong-input", input, used, metered, why }]
        : [],
    );
  });
  const charges = own.charges.flatMap(({ name, formula }): Cause[] =>
    (
      [
        ["0", "The charge is missing"],
        [`2 * (${formula})`, "The charge was added twice"],
      ] as const
    ).flatMap(([used, why]) =>
      reproduces(withFormula(own, name, used), bill.usage, bill.billed)
        ? [{ kind: "wrong-formula", step: name, used, proven: formula, why }]
        : [],
    ),
  );
  return [...inputs, ...charges];
}

function withFormula(program: Program, step: string, formula: string): Program {
  const swap = <T extends { name: string; expr: Expr }>(list: T[]): T[] =>
    list.map((item) => (item.name === step ? { ...item, expr: parseFormula(formula) } : item));
  return { ...program, quantities: swap(program.quantities), charges: swap(program.charges) };
}

const attemptOn = (names: readonly string[]) => z.object({ step: z.enum(names), formula: z.string().min(1).max(600) });
type Attempt = z.infer<ReturnType<typeof attemptOn>>;

const SYSTEM = `You investigate one electricity bill that is wrong. Find the single mistake that gives exactly the billed amount.
You propose one changed formula at a time. A program tests it and tells you the result.
In "step" put the name of the quantity or charge to change. In "formula" put only the new right-hand side, such as 2 * kw.
Think of mistakes that people make with a price book: a price from the wrong column or row, a wrong block limit, a price applied to the wrong quantity.
Use only numbers that are printed in the quotes or used in the formulas. A price worked out backwards from the billed amount explains nothing and is refused.
Answer only with the requested JSON.`;

/**
 * Any bill can be "explained" by a price worked out backwards from its total. So a proposal may use
 * only numbers that the price book prints, and it must still give the billed amount to the cent.
 */
function test(
  own: ProvenProgram,
  bill: Bill,
  { step: name, formula }: Attempt,
): { cause: Cause | null; result: string } {
  const steps = [...own.quantities, ...own.charges];
  const proven = steps.find((step) => step.name === name)?.formula ?? "";
  try {
    const printed = steps.flatMap(({ cites }) => cites.map(({ quote }) => quote)).join(" | ");
    const [invented] = uncitedNumbers(parseFormula(formula), printed);
    if (invented) return { cause: null, result: `Refused. The quotes do not contain ${invented}` };
    const { total } = price(withFormula(own, name, formula), bill.usage);
    const why = "Every number in it is printed in the price book";
    const cause: Cause = { kind: "wrong-formula", step: name, used: formula, proven, why };
    return {
      cause: matchesToTheCent(total, new D(bill.billed)) ? cause : null,
      result: `It gives ${dollars(total)}, and the bill says ${dollars(new D(bill.billed))}`,
    };
  } catch (error) {
    if (!(error instanceof FormulaError)) throw error;
    return { cause: null, result: error.message };
  }
}

export interface Investigator {
  ask: Ask;
  vendor: Vendor;
  mostTests: number;
}

/**
 * The next step towards a cause: code's own checks first, then one idea of an agent at a time. Every
 * cause returned here reproduces the billed amount to the cent. Several may fit, and all are kept.
 */
export async function explain(
  bill: Bill,
  tests: readonly Of<"tested">[],
  programs: ProvenPrograms,
  investigator: Investigator,
): Promise<Of<"explained"> | Of<"tested">> {
  const own = programs.get(bill.schedule);
  if (!own) throw new Error(`No proven program for ${bill.schedule}`);
  if (tests.length === 0) {
    const known = knownMistakes(bill, programs, own);
    const causes = known.length > 0 ? known : slipsOfTheHand(bill, own);
    if (causes.length > 0) return { type: "explained", causes, agent: "not-needed" };
  }
  if (tests.length >= investigator.mostTests) return { type: "explained", causes: [], agent: "searched" };

  try {
    const { value } = await investigator.ask(investigator.vendor, {
      purpose: "bill.investigate",
      system: SYSTEM,
      prompt: question(own, bill, tests),
      schema: attemptOn([...own.quantities, ...own.charges].map(({ name }) => name)),
      effort: "low",
    });
    const { cause, result } = test(own, bill, value);
    return cause ? { type: "explained", causes: [cause], agent: "searched" } : { type: "tested", ...value, result };
  } catch (error) {
    if (!(error instanceof ModelError)) throw error; // A vendor outage leaves the bill unexplained, for a person.
    return { type: "explained", causes: [], agent: "unavailable" };
  }
}

function question(own: ProvenProgram, bill: Bill, tests: readonly Of<"tested">[]): string {
  const correct = price(own, bill.usage);
  const amounts = new Map([...correct.quantities, ...correct.lines].map(({ name, amount }) => [name, amount]));
  const lines = [...own.quantities, ...own.charges].map(
    ({ name, formula, cites }) =>
      `  ${name} = ${formula} = ${amounts.get(name)}\n${cites.map(({ page, quote }) => `    page ${page}: "${quote}"`).join("\n")}`,
  );
  const task = `Billed: ${dollars(new D(bill.billed))}. Correct: ${dollars(correct.total)}. Difference: ${dollars(new D(bill.billed).minus(correct.total))}.

Metered inputs:
${own.needs.map((name) => `  ${name} = ${bill.usage[name]} (${USAGE_NAMES[name]})`).join("\n")}

Proven formulas, what they give, and the price book behind them:
${lines.join("\n")}

Formulas may use numbers, + - * /, comparisons, min, max, round(x, places) and if(condition, then, else).`;
  const log = tests.map(({ step, formula, result }, at) => `TEST ${at + 1}: ${step} = ${formula}\nRESULT: ${result}.`);
  return [task, ...log].join("\n\n");
}
