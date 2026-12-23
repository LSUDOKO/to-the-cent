import { parseArgs } from "node:util";
import { type Outcome, proveSchedule } from "@/agents/prove-schedule";
import { createAsk } from "@/models/ask";
import { claudeCli, codexCli, geminiCli } from "@/models/cli";
import { Recordings } from "@/models/recordings";
import { loadKingsportBook, loadKingsportSchedules, type Schedule } from "@/sources/kingsport";
import { dollars, matchesToTheCent } from "@/tariff/money";
import { type Program, price } from "@/tariff/program";

/** Run the whole proof for one schedule, then score it on bills no agent and no gate has seen. */
const { values } = parseArgs({
  options: { schedule: { type: "string" }, replay: { type: "boolean", default: false } },
});
const schedule = (await loadKingsportSchedules()).find(({ id }) => id === values.schedule);
if (!schedule) throw new Error("usage: bun scripts/prove.ts --schedule mgs-secondary [--replay]");

const ask = createAsk(
  { openai: codexCli(), anthropic: claudeCli(), google: geminiCli() },
  {
    mode: values.replay ? "replay" : "record",
    recordings: new Recordings("data/recordings"),
    timeoutMs: 180_000,
    attempts: 2,
    backoffMs: 1000,
  },
);

const heldOutScore = (program: Program, { heldOut }: Schedule): string => {
  const right = heldOut.filter(({ usage, total }) => matchesToTheCent(price(program, usage).total, total)).length;
  return `${right} of ${heldOut.length} held-out bills to the cent`;
};

function describe({ decision }: Outcome, tested: Schedule): string[] {
  switch (decision.kind) {
    case "proven":
      return [`PROVEN ${JSON.stringify(decision.record)}`, heldOutScore(decision.program, tested)];
    case "disputed":
      return [
        `DISPUTED ${decision.count} of ${decision.outOf} bills differ. Found in ${decision.explanation.tests} tests:`,
        ...decision.explanation.departures.map(
          ({ step, priceBook, calculator }) => `  ${step}: price book ${priceBook} | calculator ${calculator}`,
        ),
        `The explanation predicts ${heldOutScore(decision.explanation.imitation, tested)}`,
      ];
    case "needs-person":
      return [`NEEDS A PERSON ${decision.reason}`];
    default: {
      const unknown: never = decision;
      return unknown;
    }
  }
}

const outcome = await proveSchedule({
  ask,
  book: await loadKingsportBook(),
  schedule,
  vendors: ["openai", "anthropic", "google"],
});
const drafts = outcome.drafts.map((draft) => `${draft.vendor} first draft: ${heldOutScore(draft.program, schedule)}`);
const rounds = outcome.rounds.map((round) =>
  round.kind === "split"
    ? `split on ${JSON.stringify(round.split.usage)}: ${round.split.totals.map(dollars).join(" or ")}. ${round.arbiter} says ${round.ruling.right}, page ${round.ruling.page}: "${round.ruling.quote}"`
    : `${round.count} of ${round.outOf} contradicted, simplest ${round.found.example.id}. ${round.arbiter} says ${round.ruling.wrong}, page ${round.ruling.page}: "${round.ruling.quote}"`,
);
const seconds = outcome.calls.reduce((sum, { milliseconds }) => sum + milliseconds, 0) / 1000;
process.stdout.write(
  `${[schedule.id, ...drafts, ...rounds, ...describe(outcome, schedule), `${outcome.calls.length} model calls, ${seconds.toFixed(0)}s of model time`].join("\n")}\n`,
);
