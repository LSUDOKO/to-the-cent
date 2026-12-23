import type { CheckedReading } from "@/readers/read";
import type { WorkedExample } from "@/sources/kingsport";
import { type Amount, D, matchesToTheCent } from "@/tariff/money";
import {
  compile,
  type PricedBill,
  type Program,
  price,
  type Reading,
  type RoundingMode,
  USAGE_NAMES,
  type UsageName,
} from "@/tariff/program";
import { findSplit, type SplittingBill } from "./split";

declare const proven: unique symbol;

/**
 * A reading that reproduced every outside answer and that a second vendor reached on its own.
 * Code that judges a customer's bill accepts only this type. Only `prove` makes a new one, and
 * `restore` brings a published one back.
 */
export type ProvenProgram = Program & { readonly [proven]: true };

export interface ProofRecord {
  readers: [string, string];
  examplesMatched: number;
  /** A habit of the utility's that its price book never states, found from its own answers. */
  unwritten: { input: UsageName; mode: RoundingMode } | null;
}

export interface Contradiction {
  example: WorkedExample;
  ours: PricedBill;
}

export type Verdict =
  | { kind: "proven"; program: ProvenProgram; record: ProofRecord }
  | { kind: "split"; split: SplittingBill }
  | { kind: "contradicted"; simplest: Contradiction; count: number; outOf: number };

const FEWEST_EXAMPLES = 8;

function contradictions(program: Program, examples: readonly WorkedExample[]): Contradiction[] {
  return examples
    .map((example) => ({ example, ours: price(program, example.usage) }))
    .filter(({ example, ours }) => !matchesToTheCent(ours.total, example.total));
}

const isWhole = (example: WorkedExample): boolean =>
  Object.entries(example.usage).every(([name, value]) => name === "power_factor" || new D(value).isInteger());

/** Whole-number bills first, then small ones: the easiest bill to reason about is the best evidence. */
function simplest(found: readonly [Contradiction, ...Contradiction[]]): Contradiction {
  return found.reduce((best, next) => {
    const [bestWhole, nextWhole] = [isWhole(best.example), isWhole(next.example)];
    if (bestWhole !== nextWhole) return nextWhole ? next : best;
    return next.example.total.lt(best.example.total) ? next : best;
  });
}

/**
 * When only fractional meter readings fail, the usual cause is rounding that the price book does
 * not mention. Accept a rounding rule only if exactly one rule explains every failure.
 */
function findUnwrittenRounding(program: Program, examples: readonly WorkedExample[]): ProofRecord["unwritten"] {
  const inputs = (Object.keys(USAGE_NAMES) as UsageName[]).filter(
    (name) => name !== "power_factor" && program.needs.includes(name),
  );
  const modes: RoundingMode[] = ["nearest", "up", "down"];
  const explanations = inputs
    .flatMap((input) => modes.map((mode) => ({ input, mode })))
    .filter(({ input, mode }) => contradictions({ ...program, rounding: { [input]: mode } }, examples).length === 0);
  const [only, ...others] = explanations;
  return only && others.length === 0 ? only : null;
}

export type Reader = Pick<CheckedReading, "vendor" | "program">;

export function prove(a: Reader, b: Reader, examples: readonly WorkedExample[]): Verdict {
  if (a.vendor === b.vendor) throw new Error("A proof needs two readings from different vendors");
  if (examples.length < FEWEST_EXAMPLES) throw new Error(`A proof needs at least ${FEWEST_EXAMPLES} outside answers`);

  const split = findSplit(a.program, b.program);
  if (split) return { kind: "split", split };

  const [first, ...rest] = contradictions(a.program, examples);
  const readers: ProofRecord["readers"] = [a.vendor, b.vendor];
  const accept = (program: Program, unwritten: ProofRecord["unwritten"]): Verdict => ({
    kind: "proven",
    program: program as ProvenProgram,
    record: { readers, examplesMatched: examples.length, unwritten },
  });
  if (!first) return accept(a.program, null);

  const failures = [first, ...rest] as const;
  if (!failures.some(({ example }) => isWhole(example))) {
    const unwritten = findUnwrittenRounding(a.program, examples);
    if (unwritten) return accept({ ...a.program, rounding: { [unwritten.input]: unwritten.mode } }, unwritten);
  }
  return { kind: "contradicted", simplest: simplest([first, ...rest]), count: failures.length, outOf: examples.length };
}

/** A proven program as plain data, so that a build can hand it to the website. */
export interface PublishedProgram {
  schedule: string;
  reading: Reading;
  rounding: Program["rounding"];
}

export function publish({ schedule, quantities, charges, minimum, rounding }: ProvenProgram): PublishedProgram {
  const plain = <T extends { expr: unknown }>({ expr: _, ...step }: T) => step;
  const reading = {
    quantities: quantities.map(plain),
    charges: charges.map(plain),
    minimum: minimum ? [plain(minimum)] : [],
  };
  return { schedule, reading, rounding };
}

export const unpack = ({ schedule, reading, rounding }: PublishedProgram): Program => ({
  ...compile(schedule, reading),
  rounding,
});

/**
 * A published program is not trusted because it was published. It must give every outside answer
 * again. The slow half of the proof, the search for a bill that splits the two readers, ran at build.
 */
export function restore(
  published: PublishedProgram,
  examples: readonly Pick<WorkedExample, "usage" | "total">[],
): ProvenProgram {
  const program = unpack(published);
  const right = examples.filter(({ usage, total }) => matchesToTheCent(price(program, usage).total, total)).length;
  if (examples.length < FEWEST_EXAMPLES || right < examples.length)
    throw new Error(`${published.schedule} gives ${right} of ${examples.length} outside answers, so it is not proven`);
  return program as ProvenProgram;
}

export const difference = ({ example, ours }: Contradiction): Amount => ours.total.minus(example.total);
