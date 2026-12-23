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

export async function readSchedule({ ask, vendor, book, schedule, repairs = 2 }: ReadRequest): Promise<CheckedReading> {
  const calls: CallRecord[] = [];
  const call = async <T>(request: ModelRequest<T>): Promise<T> => {
    const { value, ...record } = await ask(vendor, request);
    calls.push({ purpose: request.purpose, ...record });
    return value;
  };

  const located = await call({
    purpose: "reader.locate",
    system: READER_SYSTEM,
    prompt: locatePrompt(book, schedule),
    schema: Pages,
    effort: "low",
  });
  const pages = [...new Set(located.pages.map(({ page }) => page))]
    .filter((page) => book.pages.has(page))
    .sort((a, b) => a - b);

  const original = compilePrompt(book, schedule, pages);
  let prompt = original;
  for (let round = 0; ; round++) {
    const purpose = round === 0 ? "reader.compile" : "reader.repair";
    const reading = await call({ purpose, system: READER_SYSTEM, prompt, schema: Reading, effort: "medium" });
    const result = inspect(book, schedule, reading);
    if ("program" in result) return { vendor, reading, program: result.program, pages, calls };
    if (round === repairs) throw new ReadingRejected(vendor, result.problems, calls);
    prompt = repairPrompt(original, reading, result.problems);
  }
}
