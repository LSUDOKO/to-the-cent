import { type Ask, askFirstAvailable } from "@/models/ask";
import type { ModelRequest, Vendor } from "@/models/types";
import { type Contradiction, type ProofRecord, type ProvenProgram, prove, type Verdict } from "@/proof/prove";
import type { SplittingBill } from "@/proof/split";
import { type CallRecord, type CheckedReading, readSchedule, repairReading } from "@/readers/read";
import type { Schedule } from "@/sources/kingsport";
import { normalize, type PriceBook } from "@/tariff/citations";
import { type ContradictionRuling, contradictionRequest, type SplitRuling, splitRequest } from "./arbiter";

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

interface Work {
  schedule: string;
  readings: [CheckedReading, CheckedReading];
  rounds: Round[];
  calls: CallRecord[];
}

export type Outcome = Work &
  (
    | { kind: "proven"; program: ProvenProgram; record: ProofRecord }
    /** Both readings follow the price book and the utility's calculator does not. A person decides. */
    | { kind: "disputed"; found: Contradiction; count: number; outOf: number; ruling: ContradictionRuling }
    | { kind: "needs-person"; reason: string }
  );

export interface ProveRequest {
  ask: Ask;
  book: PriceBook;
  schedule: Schedule;
  /** The first two that answer become readers. A vendor not used as a reader is the arbiter. */
  vendors: readonly [Vendor, Vendor, Vendor];
  mostRounds?: number;
}

export async function proveSchedule({ ask, book, schedule, vendors, mostRounds = 3 }: ProveRequest): Promise<Outcome> {
  const read = (vendor: Vendor) => readSchedule({ ask, vendor, book, schedule: schedule.title });
  const [one, two, three] = vendors;
  const attempts = await Promise.allSettled([read(one), read(two)]);
  let readings = attempts.flatMap((attempt) => (attempt.status === "fulfilled" ? [attempt.value] : []));
  if (readings.length < 2) readings = [...readings, await read(three)];
  const [a, b] = readings;
  if (!a || !b)
    throw new AggregateError(
      attempts.flatMap((attempt) => (attempt.status === "rejected" ? [attempt.reason] : [])),
      "Fewer than two vendors could read this schedule",
    );

  const work: Work = { schedule: schedule.id, readings: [a, b], rounds: [], calls: [...a.calls, ...b.calls] };
  const arbitrate = async <T extends { page: number; quote: string }>(request: ModelRequest<T>) => {
    const readers = new Set(work.readings.map(({ vendor }) => vendor));
    const { value, ...record } = await askFirstAvailable(ask, vendors, readers, request);
    work.calls.push({ purpose: request.purpose, ...record });
    const supported = normalize(book.pages.get(value.page) ?? "").includes(normalize(value.quote));
    return { ruling: value, arbiter: record.vendor, supported };
  };
  const repair = async (which: 0 | 1, problem: string) => {
    const before = work.readings[which];
    const after = await repairReading({ ask, book, schedule: schedule.title }, before, { step: "bill", problem });
    work.calls.push(...after.calls);
    work.readings[which] = after;
  };

  for (;;) {
    const verdict: Verdict = prove(...work.readings, schedule.calibration);
    if (verdict.kind === "proven") return { ...work, ...verdict };
    if (work.rounds.length === mostRounds)
      return { ...work, kind: "needs-person", reason: `No proof after ${mostRounds} rulings` };

    if (verdict.kind === "split") {
      const { ruling, arbiter, supported } = await arbitrate(
        splitRequest(book, schedule.title, work.readings, verdict.split),
      );
      work.rounds.push({ kind: "split", split: verdict.split, ruling, arbiter });
      if (ruling.right === "unclear" || !supported)
        return {
          ...work,
          kind: "needs-person",
          reason: supported ? ruling.reason : "The arbiter's quote is not on the page it named",
        };
      const problem = `An independent reader checked the bill ${JSON.stringify(verdict.split.usage)} and found your total wrong. Page ${ruling.page} says "${ruling.quote}". ${ruling.reason}`;
      const wrong = ([0, 1] as const).filter((which) => ruling.right !== (which === 0 ? "first" : "second"));
      await Promise.all(wrong.map((which) => repair(which, problem)));
      continue;
    }

    const { simplest: found, count, outOf } = verdict;
    const { ruling, arbiter, supported } = await arbitrate(
      contradictionRequest(book, schedule.title, work.readings, found),
    );
    work.rounds.push({ kind: "contradicted", found, count, outOf, ruling, arbiter });
    if (ruling.wrong === "unclear" || !supported)
      return {
        ...work,
        kind: "needs-person",
        reason: supported ? ruling.reason : "The arbiter's quote is not on the page it named",
      };
    if (ruling.wrong === "calculator") return { ...work, kind: "disputed", found, count, outOf, ruling };
    const problem = `For the bill ${JSON.stringify(found.example.usage)} the utility's own calculator gives ${found.example.total} dollars and your formulas give ${found.ours.total}. An independent reader found that your reading departs from the pages. Page ${ruling.page} says "${ruling.quote}". ${ruling.reason}`;
    await Promise.all([repair(0, problem), repair(1, problem)]);
  }
}
