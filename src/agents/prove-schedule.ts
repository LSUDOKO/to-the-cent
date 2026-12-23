import { type Ask, askFirstAvailable } from "@/models/ask";
import { ModelError, type ModelRequest, NoIndependentVendor, type Vendor } from "@/models/types";
import { type Contradiction, type ProofRecord, type ProvenProgram, prove } from "@/proof/prove";
import type { SplittingBill } from "@/proof/split";
import { type CallRecord, type CheckedReading, ReadingRejected, readSchedule, repairReading } from "@/readers/read";
import type { Schedule } from "@/sources/kingsport";
import { type PriceBook, quoteExists } from "@/tariff/citations";
import { type ContradictionRuling, contradictionRequest, type SplitRuling, splitRequest } from "./arbiter";
import { type Explanation, investigateCalculator } from "./investigate";

export type Round =
  | { kind: "split"; split: SplittingBill; ruling: SplitRuling; arbiter: Vendor }
  | {
      kind: "contradicted";
      found: Contradiction;
      count: number;
      outOf: number;
      ruling: ContradictionRuling;
      arbiter: Vendor;
    };

export type Decision =
  | { kind: "proven"; program: ProvenProgram; record: ProofRecord }
  /** Code reproduced every calculator answer by changing named steps of the price book's formulas. */
  | { kind: "disputed"; explanation: Explanation; count: number; outOf: number }
  | { kind: "needs-person"; reason: string };

/** Everything that happened, kept whatever the decision was. */
export interface Outcome {
  schedule: string;
  /** Written before either reader saw any feedback. After a repair the two are no longer independent. */
  drafts: CheckedReading[];
  rounds: Round[];
  calls: CallRecord[];
  decision: Decision;
}

export interface ProveRequest {
  ask: Ask;
  book: PriceBook;
  schedule: Schedule;
  /** The first two that answer become readers. A vendor not used as a reader is the arbiter. */
  vendors: readonly [Vendor, Vendor, Vendor];
  mostRounds?: number;
}

const needsPerson = (reason: string): Decision => ({ kind: "needs-person", reason });

export async function proveSchedule(request: ProveRequest): Promise<Outcome> {
  const { schedule } = request;
  const history: Omit<Outcome, "decision"> = { schedule: schedule.id, drafts: [], rounds: [], calls: [] };
  try {
    return { ...history, decision: await decide(request, history) };
  } catch (error) {
    // A vendor that is down or cannot support its reading is a reason to stop, not to lose the evidence.
    if (error instanceof ReadingRejected) history.calls.push(...error.calls);
    else if (!(error instanceof ModelError || error instanceof NoIndependentVendor)) throw error;
    return { ...history, decision: needsPerson(error.message) };
  }
}

async function firstDrafts({ ask, book, schedule, vendors }: ProveRequest, history: Omit<Outcome, "decision">) {
  const read = async (vendor: Vendor): Promise<CheckedReading | null> => {
    try {
      const draft = await readSchedule({ ask, vendor, book, schedule: schedule.title });
      history.calls.push(...draft.calls);
      return draft;
    } catch (error) {
      if (error instanceof ReadingRejected) history.calls.push(...error.calls);
      else if (!(error instanceof ModelError)) throw error;
      return null;
    }
  };
  const [one, two, three] = vendors;
  const pair = await Promise.all([read(one), read(two)]);
  const answered = pair.filter((draft) => draft !== null);
  if (answered.length === 1) answered.push(...[await read(three)].filter((draft) => draft !== null));
  history.drafts.push(...answered); // In vendor order, not in the order they happened to finish.
  const [a, b] = answered;
  return a && b ? ([a, b] satisfies [CheckedReading, CheckedReading]) : null;
}

async function decide(request: ProveRequest, history: Omit<Outcome, "decision">): Promise<Decision> {
  const { ask, book, schedule, vendors, mostRounds = 3 } = request;
  const { rounds, calls } = history;
  const readings = await firstDrafts(request, history);
  if (!readings) return needsPerson("Fewer than two vendors could support a reading of this schedule");
  const readers = new Set(readings.map(({ vendor }) => vendor));

  const arbitrate = async <T extends { page: number; quote: string }>(question: ModelRequest<T>) => {
    const { value: ruling, ...record } = await askFirstAvailable(ask, vendors, readers, question);
    calls.push({ purpose: question.purpose, ...record });
    const supported = quoteExists(book, ruling);
    return { ruling, arbiter: record.vendor, supported };
  };
  const repair = async (which: 0 | 1, problem: string) => {
    const after = await repairReading({ ask, book, schedule: schedule.title }, readings[which], {
      step: "bill",
      problem,
    });
    calls.push(...after.calls);
    readings[which] = after;
  };

  for (;;) {
    const verdict = prove(...readings, schedule.calibration);
    if (verdict.kind === "proven") return verdict;
    if (rounds.length === mostRounds) return needsPerson(`No proof after ${mostRounds} rulings`);

    if (verdict.kind === "split") {
      const { split } = verdict;
      const { ruling, arbiter, supported } = await arbitrate(splitRequest(book, schedule.title, readings, split));
      rounds.push({ kind: "split", split, ruling, arbiter });
      if (!supported) return needsPerson("The arbiter's quote is not on the page it named");
      if (ruling.right === "unclear") return needsPerson(ruling.reason);
      const problem = `An independent reader checked the bill ${JSON.stringify(split.usage)} and found your total wrong. Page ${ruling.page} says "${ruling.quote}". ${ruling.reason}`;
      const wrong = ([0, 1] as const).filter((which) => ruling.right !== (which === 0 ? "first" : "second"));
      await Promise.all(wrong.map((which) => repair(which, problem)));
      continue;
    }

    const { simplest: found, count, outOf } = verdict;
    const { ruling, arbiter, supported } = await arbitrate(contradictionRequest(book, schedule.title, readings, found));
    rounds.push({ kind: "contradicted", found, count, outOf, ruling, arbiter });
    if (!supported) return needsPerson("The arbiter's quote is not on the page it named");
    if (ruling.wrong === "unclear") return needsPerson(ruling.reason);
    if (ruling.wrong === "calculator") {
      const explanation = await investigateCalculator({
        ask,
        vendors,
        schedule: schedule.title,
        reading: readings[0].reading,
        examples: schedule.calibration,
        calls,
      });
      if (explanation) return { kind: "disputed", explanation, count, outOf };
      return needsPerson(`${arbiter} blames the calculator, but no change to the formulas reproduces its answers`);
    }
    const problem = `For the bill ${JSON.stringify(found.example.usage)} the utility's own calculator gives ${found.example.total} dollars and your formulas give ${found.ours.total}. An independent reader found that your reading departs from the pages. Page ${ruling.page} says "${ruling.quote}". ${ruling.reason}`;
    await Promise.all([repair(0, problem), repair(1, problem)]);
  }
}
