import { parseArgs } from "node:util";
import { createAsk } from "@/models/ask";
import { claudeCli, codexCli, geminiCli } from "@/models/cli";
import { Recordings } from "@/models/recordings";
import type { Vendor } from "@/models/types";
import { readSchedule } from "@/readers/read";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";
import { matchesToTheCent } from "@/tariff/money";
import { price } from "@/tariff/program";

/** Read one schedule with one vendor and mark it against the utility's calculator. */
const { values } = parseArgs({ options: { schedule: { type: "string" }, vendor: { type: "string" } } });
const vendor = (["openai", "anthropic", "google"] as const).find((name) => name === values.vendor) satisfies
  | Vendor
  | undefined;
const schedule = (await loadKingsportSchedules()).find(({ id }) => id === values.schedule);
if (!vendor || !schedule)
  throw new Error("usage: bun scripts/read.ts --schedule mgs-secondary --vendor openai|anthropic|google");

const ask = createAsk(
  { openai: codexCli(), anthropic: claudeCli(), google: geminiCli() },
  { mode: "record", recordings: new Recordings("data/recordings"), timeoutMs: 180_000, attempts: 2, backoffMs: 1000 },
);
const { reading, program, pages, calls } = await readSchedule({
  ask,
  vendor,
  book: await loadKingsportBook(),
  schedule: schedule.title,
});
const misses = schedule.calibration.filter(({ usage, total }) => !matchesToTheCent(price(program, usage).total, total));
const lines = [
  `${vendor} ${schedule.id}: pages ${pages.join(", ")}`,
  ...[...reading.quantities, ...reading.charges, ...reading.minimum].map(
    ({ name, formula }) => `  ${name} = ${formula}`,
  ),
  ...calls.map(
    ({ purpose, model, milliseconds, source }) =>
      `  ${purpose}: ${model}, ${(milliseconds / 1000).toFixed(1)}s, ${source}`,
  ),
  `  matches ${schedule.calibration.length - misses.length} of ${schedule.calibration.length} calibration bills`,
  ...misses
    .slice(0, 4)
    .map(
      ({ id, usage, total }) =>
        `  miss ${id}: kw ${usage.kw}, kwh ${usage.kwh}, ours ${price(program, usage).total}, calculator ${total}`,
    ),
];
process.stdout.write(`${lines.join("\n")}\n`);
