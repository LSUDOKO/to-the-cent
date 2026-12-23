import { z } from "zod";
import { type Ask, askFirstAvailable } from "@/models/ask";
import type { Vendor } from "@/models/types";
import type { CallRecord } from "@/readers/read";
import type { WorkedExample } from "@/sources/kingsport";
import { FormulaError } from "@/tariff/formula";
import { dollars, matchesToTheCent } from "@/tariff/money";
import { compile, type Program, price, type Reading, USAGE_NAMES } from "@/tariff/program";
import { inputs } from "./arbiter";

const SYSTEM = `You work out how a utility's bill calculator differs from its own published price book.
You cannot see inside the calculator. You can propose changes to the price book's formulas, and a program will test them.
Answer only with the requested JSON.`;

const Change = z.object({
  step: z.string().describe("The name of the quantity, charge or minimum to change"),
  formula: z.string().min(1).max(600).describe("The formula the calculator seems to use"),
  why: z.string().min(5).max(300),
});
type Change = z.infer<typeof Change>;
const Proposal = z.object({ changes: z.array(Change).min(1).max(8) });

/** One place where the calculator differs from both readings. Either side may be the wrong one. */
export interface Departure {
  step: string;
  label: string;
  reading: string;
  calculator: string;
  why: string;
}

export interface Explanation {
  departures: Departure[];
  /** Imitates the calculator. It is evidence about the calculator and must never judge a bill. */
  imitation: Program;
  tests: number;
}

export interface InvestigateRequest {
  ask: Ask;
  /** Tried in order. Code tests every proposal, so the investigator may be a vendor that was also a reader. */
  vendors: readonly Vendor[];
  schedule: string;
  reading: Reading;
  examples: readonly WorkedExample[];
  calls: CallRecord[];
  mostTests?: number;
}

const steps = (reading: Reading) => [...reading.quantities, ...reading.charges, ...reading.minimum];

function applyChanges(reading: Reading, changes: readonly Change[]): Reading {
  const known = new Set(steps(reading).map(({ name }) => name));
  const unknown = changes.find(({ step }) => !known.has(step));
  if (unknown) throw new FormulaError(`There is no step named "${unknown.step}"`);
  const formulas = new Map(changes.map(({ step, formula }) => [step, formula]));
  const change = <T extends { name: string; formula: string }>(list: T[]) =>
    list.map((step) => ({ ...step, formula: formulas.get(step.name) ?? step.formula }));
  return {
    quantities: change(reading.quantities),
    charges: change(reading.charges),
    minimum: change(reading.minimum),
  };
}

const misses = (program: Program, examples: readonly WorkedExample[]) =>
  examples.filter(({ usage, total }) => !matchesToTheCent(price(program, usage).total, total));

/** Line by line, because totals alone would leave the investigator guessing. */
function evidence(program: Program, examples: readonly WorkedExample[]): string {
  const missed = misses(program, examples);
  const matched = examples.filter((example) => !missed.includes(example));
  const show = (example: WorkedExample): string => {
    const ours = price(program, example.usage);
    return [
      `Bill ${example.id}: ${inputs(example.usage)}`,
      `  Formulas: ${[...ours.quantities.map(({ name, amount }) => `${name} ${amount}`), ...ours.lines.map(({ name, amount }) => `${name} ${dollars(amount)}`), `total ${dollars(ours.total)}`].join("; ")}`,
      `  Calculator: ${[...example.lines.map(({ label, amount }) => `${label} ${dollars(amount)}`), `total ${dollars(example.total)}`].join("; ")}`,
    ].join("\n");
  };
  return `${matched.length} of ${examples.length} bills match to the cent.

BILLS THAT DO NOT MATCH
${missed.slice(0, 7).map(show).join("\n")}

BILLS THAT MATCH
${matched.slice(0, 2).map(show).join("\n") || "none"}`;
}

/** Drop every change the evidence does not need, so a guess cannot ride along with a real finding. */
function onlyNeeded(reading: Reading, schedule: string, changes: Change[], examples: readonly WorkedExample[]) {
  return changes.reduce((kept, change) => {
    const without = kept.filter((other) => other !== change);
    const stillExplains = misses(compile(schedule, applyChanges(reading, without)), examples).length === 0;
    return stillExplains ? without : kept;
  }, changes);
}

/**
 * Propose, test, read the result, propose again. The model decides what to try. Code decides
 * whether it worked: every answer must be reproduced to the cent.
 */
export async function investigateCalculator(request: InvestigateRequest): Promise<Explanation | null> {
  const { ask, vendors, schedule, reading, examples, calls, mostTests = 5 } = request;
  const task = `Customer class: ${schedule}

These formulas follow the price book:
${steps(reading)
  .map(({ name, formula }) => `  ${name} = ${formula}`)
  .join("\n")}

Inputs given for every bill:
${Object.entries(USAGE_NAMES)
  .map(([name, meaning]) => `  ${name}: ${meaning}`)
  .join("\n")}

Formulas may use numbers, + - * /, comparisons, min, max, round(x, places) and if(condition, then, else). Compare the lines, find each formula the calculator must be using instead, and list every step that has to change. Leave a step out if it already matches. Several steps may differ at once.

${evidence(compile(schedule, reading), examples)}`;

  const log: string[] = [];
  for (let test = 1; test <= mostTests; test++) {
    const { value, ...record } = await askFirstAvailable(ask, vendors, new Set(), {
      purpose: "investigator.test",
      system: SYSTEM,
      prompt: [task, ...log].join("\n\n"),
      schema: Proposal,
      effort: "medium",
    });
    calls.push({ purpose: "investigator.test", ...record });
    const { changes } = value;
    const proposal = `YOUR TEST ${test}\n${changes.map(({ step, formula }) => `  ${step} = ${formula}`).join("\n")}`;
    try {
      const imitation = compile(schedule, applyChanges(reading, changes));
      if (misses(imitation, examples).length > 0) {
        log.push(`${proposal}\nRESULT: ${evidence(imitation, examples)}`);
        continue;
      }
      const needed = onlyNeeded(reading, schedule, changes, examples);
      const departures = needed.flatMap(({ step, formula, why }) => {
        const original = steps(reading).find(({ name }) => name === step);
        return original ? [{ step, label: original.label, reading: original.formula, calculator: formula, why }] : [];
      });
      return { departures, imitation: compile(schedule, applyChanges(reading, needed)), tests: test };
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error;
      log.push(`${proposal}\nRESULT: rejected. ${error.message}`);
    }
  }
  return null;
}
