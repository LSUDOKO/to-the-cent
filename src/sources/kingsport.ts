import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { PriceBook } from "@/tariff/citations";
import { type Amount, D } from "@/tariff/money";
import type { Usage } from "@/tariff/program";

const FOLDER = new URL("../../data/kingsport/", import.meta.url);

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
  const file = BookFile.parse(JSON.parse(await readFile(new URL("book.json", FOLDER), "utf8")));
  return { id: file.id, title: file.title, pages: new Map(file.pages.map(({ page, text }) => [page, text])) };
}

export async function loadKingsportSchedules(): Promise<Schedule[]> {
  const file = AnswersFile.parse(JSON.parse(await readFile(new URL("answers.json", FOLDER), "utf8")));
  return Object.entries(file.schedules).map(([id, { title, cases }]) => {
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
