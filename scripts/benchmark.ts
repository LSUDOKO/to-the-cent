import { writeFile } from "node:fs/promises";
import { type Outcome, proveSchedule } from "@/agents/prove-schedule";
import { type ApproachResult, compareApproaches, type ProvenSchedule } from "@/bench/approaches";
import type { AuditScore, PricingScore } from "@/bench/benchmark";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";
import { localAsk } from "./local-ask";

/** Rebuild docs/RESULTS.md from recorded model answers. No model is called, and all arithmetic runs again. */
const [book, schedules] = await Promise.all([loadKingsportBook(), loadKingsportSchedules()]);
const ask = localAsk("replay");
const entries: ProvenSchedule[] = [];
for (const schedule of schedules) {
  entries.push({
    schedule,
    outcome: await proveSchedule({ ask, book, schedule, vendors: ["openai", "anthropic", "google"] }),
  });
}
const results = compareApproaches(entries);

const table = (head: string[], rows: (string | number)[][]): string =>
  [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");
const pricing = (pick: (result: ApproachResult) => PricingScore): string =>
  table(
    ["Approach", "Right", "Wrong", "No answer"],
    results.map((result) => {
      const { right, wrong, noAnswer } = pick(result);
      return [result.name, right, wrong, noAnswer];
    }),
  );

const audit = (pick: (result: ApproachResult) => AuditScore): string =>
  table(
    ["Approach", "Wrong bills caught", "With the right amount", "Right bills accused", "No answer"],
    results.map((result) => {
      const score = pick(result);
      return [
        result.name,
        `${score.caught} of ${score.wrongBills}`,
        score.rightAmount,
        `${score.accused} of ${score.rightBills}`,
        score.noAnswer,
      ];
    }),
  );

const describe = ({ decision, rounds }: Outcome): string => {
  if (decision.kind === "proven") {
    const { unwritten } = decision.record;
    const rule = unwritten ? `. Found an unstated rule: \`${unwritten.input}\` is rounded ${unwritten.mode}` : "";
    return `Proven. Rulings needed: ${rounds.length}${rule}`;
  }
  if (decision.kind === "disputed") {
    return `Disputed. Steps where the calculator disagrees with both readings: ${decision.explanation.departures.length}`;
  }
  return "Needs a person";
};

const disputes = entries.flatMap(({ schedule, outcome: { decision } }) =>
  decision.kind === "disputed"
    ? [
        `### ${schedule.title}`,
        table(
          ["Step", "Both readings", "Calculator behaves like"],
          decision.explanation.departures.map(({ label, reading, calculator }) => [
            label,
            `\`${reading}\``,
            `\`${calculator}\``,
          ]),
        ),
      ]
    : [],
);
const calls = entries.flatMap(({ outcome }) => outcome.calls);
const minutes = calls.reduce((sum, { milliseconds }) => sum + milliseconds, 0) / 60_000;

const report = [
  "# Benchmark results",
  "Made by `bun scripts/benchmark.ts` from the recorded model answers in `data/recordings`. The plan is in [BENCHMARK.md](BENCHMARK.md). It was written before these runs.",
  "## Test 1: price held-out bills to the cent",
  "Whole-number demand:",
  pricing(({ whole }) => whole),
  "Fractional demand:",
  pricing(({ fractional }) => fractional),
  "## Test 2: find the wrong bills",
  "The mistakes in these bills were planted by this project. All twelve schedules:",
  audit((result) => result.audit),
  `Only the ${entries.filter(({ outcome }) => outcome.decision.kind === "proven").length} schedules that To The Cent proved:`,
  audit((result) => result.auditProven),
  "Read the two tables together. On the other schedules the calculator disagrees with both readings, so a right bill there is only right according to the calculator. To The Cent gives no answer on them.",
  "## What happened on each schedule",
  table(
    ["Schedule", "Outcome"],
    entries.map(({ schedule, outcome }) => [schedule.title, describe(outcome)]),
  ),
  ...(disputes.length > 0
    ? [
        "## Where the calculator disagrees with both readings",
        "The right-hand column reproduces every calibration answer of the calculator. It does not show which side is correct: the calculator may depart from the price book, or both readers may have misread it.",
        ...disputes,
      ]
    : []),
  "## Cost",
  `${calls.length} model calls and ${minutes.toFixed(1)} minutes of model time for ${schedules.length} schedules. Reading happens once for each price book. Checking a bill afterwards uses no model.`,
].join("\n\n");
await writeFile("docs/RESULTS.md", `${report}\n`);
process.stdout.write(`${report}\n`);
