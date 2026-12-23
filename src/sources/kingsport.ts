import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { PriceBook } from "@/tariff/citations";
import { type Amount, D } from "@/tariff/money";
import type { Usage } from "@/tariff/program";

const file = (name: string): string => join(process.cwd(), "data", "kingsport", name);

const BookFile = z.object({
  id: z.string(),
  title: z.string(),
  source: z.url(),
  pages: z.array(z.object({ page: z.number().int().positive(), text: z.string() })),
});

const Quantity = z.string().regex(/^\d+(\.\d+)?$/);
const UsageFile = z.object({
  kwh: Quantity,
  on_peak_kwh: Quantity,
  off_peak_kwh: Quantity,
  kw: Quantity,
  on_peak_kw: Quantity,
  off_peak_kw: Quantity,
  kvar: Quantity,
  power_factor: Quantity,
  contract_demand: Quantity,
  prior_peak_demand: Quantity,
});
const Total = z.object({ total: z.string() });
const MistakesFile = z.object({
  wrongSchedule: Total.extend({ used: z.string() }),
  energyTwice: Total.optional(),
  oldPeak: Total.optional(),
});
const AnswersFile = z.object({
  source: z.url(),
  schedules: z.record(
    z.string(),
    z.object({
      title: z.string(),
      cases: z.array(
        z.object({
          id: z.string(),
          usage: UsageFile,
          lines: z.array(z.object({ label: z.string(), amount: z.string() })),
          total: z.string(),
          mistakes: MistakesFile,
        }),
      ),
    }),
  ),
});

/** One bill whose right answer comes from outside this project. */
export interface WorkedExample {
  id: string;
  usage: Usage;
  lines: { label: string; amount: Amount }[];
  total: Amount;
}

/** A held-out bill, with what the utility's calculator says when someone makes a mistake. */
export interface HeldOutBill extends WorkedExample {
  mistakes: z.infer<typeof MistakesFile>;
}

export interface Schedule {
  id: string;
  title: string;
  /** Seen by the proof gate and by repairs. */
  calibration: WorkedExample[];
  /** Never shown to an agent or used to fix anything. Scores are reported on these only. */
  heldOut: HeldOutBill[];
}

export async function loadKingsportBook(): Promise<PriceBook> {
  const book = BookFile.parse(JSON.parse(await readFile(file("book.json"), "utf8")));
  return { id: book.id, title: book.title, pages: new Map(book.pages.map(({ page, text }) => [page, text])) };
}

export async function loadKingsportSchedules(): Promise<Schedule[]> {
  const answers = AnswersFile.parse(JSON.parse(await readFile(file("answers.json"), "utf8")));
  return Object.entries(answers.schedules).map(([id, { title, cases }]) => {
    const examples = cases.map((example) => ({
      id: example.id,
      usage: example.usage,
      lines: example.lines.map(({ label, amount }) => ({ label, amount: new D(amount) })),
      total: new D(example.total),
      mistakes: example.mistakes,
    }));
    return {
      id,
      title,
      calibration: examples.filter((_, index) => index % 2 === 0),
      heldOut: examples.filter((_, index) => index % 2 === 1),
    };
  });
}

const CellsFile = z.object({
  schedule: z.string(),
  cells: z.array(z.object({ step: z.string(), cell: z.string(), holds: z.string(), meaning: z.string() })),
});

/** Formulas copied out of the calculator. For people to compare with an explanation, never for an agent. */
export async function loadCalculatorCells(schedule: string): Promise<z.infer<typeof CellsFile>["cells"]> {
  const found = CellsFile.parse(JSON.parse(await readFile(file("ip-secondary-cells.json"), "utf8")));
  return found.schedule === schedule ? found.cells : [];
}
