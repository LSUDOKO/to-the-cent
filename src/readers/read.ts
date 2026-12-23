import { z } from "zod";
import type { Ask } from "@/models/ask";
import type { ModelRequest, Reply, Vendor } from "@/models/types";
import { type CitationProblem, checkCitations, type PriceBook } from "@/tariff/citations";
import { FormulaError } from "@/tariff/formula";
import { compile, type Program, Reading } from "@/tariff/program";
import { compilePrompt, locatePrompt, READER_SYSTEM, repairPrompt } from "./prompts";

const Pages = z.object({
  pages: z
    .array(z.object({ page: z.number().int().positive(), why: z.string() }))
    .min(1)
    .max(16),
});

export interface CallRecord extends Omit<Reply<unknown>, "value"> {
  purpose: string;
}

/** One vendor's reading of one schedule, compiled and with every citation checked. */
export interface CheckedReading {
  vendor: Vendor;
  /** What the model said first, before any check. This is what a single model would have used. */
  firstAnswer: Reading;
  reading: Reading;
  program: Program;
  pages: number[];
  calls: CallRecord[];
}

export class ReadingRejected extends Error {
  override name = "ReadingRejected";
  constructor(
    readonly vendor: Vendor,
    readonly problems: CitationProblem[],
    readonly calls: CallRecord[],
  ) {
    super(
      `${vendor} could not support its reading: ${problems.map(({ step, problem }) => `${step}: ${problem}`).join("; ")}`,
    );
  }
}

export interface ReadRequest {
  ask: Ask;
  vendor: Vendor;
  book: PriceBook;
  schedule: string;
  repairs?: number;
}

function inspect(
  book: PriceBook,
  schedule: string,
  reading: Reading,
): { program: Program } | { problems: CitationProblem[] } {
  try {
    const program = compile(schedule, reading);
    const problems = checkCitations(book, reading);
    return problems.length > 0 ? { problems } : { program };
  } catch (error) {
    if (!(error instanceof FormulaError)) throw error;
    return { problems: [{ step: "formula", problem: error.message }] };
  }
}

export const callRecorder =
  (ask: Ask, vendor: Vendor, calls: CallRecord[]) =>
  async <T>(request: ModelRequest<T>): Promise<T> => {
    const { value, ...record } = await ask(vendor, request);
    calls.push({ purpose: request.purpose, ...record });
    return value;
  };

export async function readSchedule(request: ReadRequest): Promise<CheckedReading> {
  const { ask, vendor, book, schedule } = request;
  const calls: CallRecord[] = [];
  const located = await callRecorder(
    ask,
    vendor,
    calls,
  )({
    purpose: "reader.locate",
    system: READER_SYSTEM,
    prompt: locatePrompt(book, schedule),
    schema: Pages,
    effort: "low",
  });
  const pages = [...new Set(located.pages.map(({ page }) => page))]
    .filter((page) => book.pages.has(page))
    .sort((a, b) => a - b);
  return compileUntilSupported(request, pages, calls, null);
}

/** Send a reading back to the vendor that wrote it, with evidence of what is wrong. */
export function repairReading(
  request: Omit<ReadRequest, "vendor">,
  previous: CheckedReading,
  problem: CitationProblem,
): Promise<CheckedReading> {
  const start = { reading: previous.reading, problems: [problem] };
  return compileUntilSupported({ ...request, vendor: previous.vendor }, previous.pages, [], start);
}

interface Rejected {
  reading: Reading;
  problems: CitationProblem[];
}

async function compileUntilSupported(
  { ask, vendor, book, schedule, repairs = 2 }: ReadRequest,
  pages: number[],
  calls: CallRecord[],
  rejected: Rejected | null,
): Promise<CheckedReading> {
  const call = callRecorder(ask, vendor, calls);
  const original = compilePrompt(book, schedule, pages);
  let firstAnswer: Reading | null = null;
  for (let round = 0; ; round++) {
    const reading = await call({
      purpose: rejected ? "reader.repair" : "reader.compile",
      system: READER_SYSTEM,
      prompt: rejected ? repairPrompt(original, rejected.reading, rejected.problems) : original,
      schema: Reading,
      effort: "medium",
    });
    firstAnswer ??= reading;
    const result = inspect(book, schedule, reading);
    if ("program" in result) return { vendor, firstAnswer, reading, program: result.program, pages, calls };
    if (round === repairs) throw new ReadingRejected(vendor, result.problems, calls);
    rejected = { reading, problems: result.problems };
  }
}
