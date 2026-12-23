import { z } from "zod";
import type { Ask } from "@/models/ask";
import { ModelError, type Vendor } from "@/models/types";
import type { ProvenProgram } from "@/proof/prove";
import { FormulaError, parseFormula } from "@/tariff/formula";
import { D, dollars, matchesToTheCent } from "@/tariff/money";
import { type Program, price, USAGE_NAMES, type Usage, type UsageName } from "@/tariff/program";
import type { Bill, CaseEvent, Cause } from "./case";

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

const Attempt = z.object({
  change: z.union([
    z.object({ kind: z.literal("input"), input: z.string(), value: z.string().regex(/^\d+(\.\d+)?$/) }),
    z.object({ kind: z.literal("formula"), step: z.string(), formula: z.string().min(1).max(600) }),
  ]),
  why: z.string().min(5).max(300),
});
type Attempt = z.infer<typeof Attempt>;

const SYSTEM = `You investigate one electricity bill that is wrong. Find the single mistake that gives exactly the billed amount.
You propose one change at a time to a proven formula or to one input. A program tests it and tells you the result.
Answer only with the requested JSON.`;

function test(own: ProvenProgram, bill: Bill, { change, why }: Attempt): { cause: Cause | null; result: string } {
  try {
    if (change.kind === "input") {
      const input = own.needs.find((name) => name === change.input);
      const metered = input && bill.usage[input];
      if (!input || metered === undefined)
        return { cause: null, result: `This schedule does not use "${change.input}"` };
      const { total } = price(own, { ...bill.usage, [input]: change.value });
      const cause: Cause = { kind: "wrong-input", input, used: change.value, metered, why };
      return { cause: matchesToTheCent(total, new D(bill.billed)) ? cause : null, result: `total ${dollars(total)}` };
    }
    const step = [...own.quantities, ...own.charges].find(({ name }) => name === change.step);
    if (!step) return { cause: null, result: `There is no step named "${change.step}"` };
    const swap = <T extends { name: string }>(list: T[]) =>
      list.map((item) => (item === (step as unknown) ? { ...item, expr: parseFormula(change.formula) } : item));
    const altered: Program = { ...own, quantities: swap(own.quantities), charges: swap(own.charges) };
    const { total } = price(altered, bill.usage);
    const cause: Cause = { kind: "wrong-formula", step: step.name, used: change.formula, proven: step.formula, why };
    return { cause: matchesToTheCent(total, new D(bill.billed)) ? cause : null, result: `total ${dollars(total)}` };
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

type Explained = Omit<Extract<CaseEvent, { type: "explained" }>, "type">;

/** Every cause returned here reproduces the billed amount to the cent. Several may fit, and all are kept. */
export async function explain(bill: Bill, programs: ProvenPrograms, investigator: Investigator): Promise<Explained> {
  const own = programs.get(bill.schedule);
  if (!own) throw new Error(`No proven program for ${bill.schedule}`);
  const known = knownMistakes(bill, programs, own);
  if (known.length > 0) return { causes: known, agent: "not-needed" };

  const correct = price(own, bill.usage);
  const lines = [
    ...correct.quantities.map(({ name, formula, amount }) => `  ${name} = ${formula} = ${amount}`),
    ...correct.lines.map(({ name, formula, amount }) => `  ${name} = ${formula} = ${dollars(amount)}`),
  ];
  const task = `Billed: ${dollars(new D(bill.billed))}. Correct: ${dollars(correct.total)}. Difference: ${dollars(new D(bill.billed).minus(correct.total))}.

Metered inputs:
${own.needs.map((name) => `  ${name} = ${bill.usage[name]} (${USAGE_NAMES[name]})`).join("\n")}

Proven formulas and what they give:
${lines.join("\n")}

Formulas may use numbers, + - * /, comparisons, min, max, round(x, places) and if(condition, then, else).`;
  const log: string[] = [];
  try {
    for (let count = 1; count <= investigator.mostTests; count++) {
      const { value } = await investigator.ask(investigator.vendor, {
        purpose: "bill.investigate",
        system: SYSTEM,
        prompt: [task, ...log].join("\n\n"),
        schema: Attempt,
        effort: "medium",
      });
      const { cause, result } = test(own, bill, value);
      if (cause) return { causes: [cause], agent: "searched" };
      log.push(
        `TEST ${count}: ${JSON.stringify(value.change)}\nRESULT: ${result}. It must be ${dollars(new D(bill.billed))}.`,
      );
    }
  } catch (error) {
    if (!(error instanceof ModelError)) throw error; // A vendor outage leaves the bill unexplained, for a person.
    return { causes: [], agent: "unavailable" };
  }
  return { causes: [], agent: "searched" };
}
