import { writeFile } from "node:fs/promises";
import { type Outcome, proveSchedule } from "@/agents/prove-schedule";
import {
  type AuditScore,
  auditBills,
  hasWholeDemand,
  type Judge,
  type PricingScore,
  scoreAudit,
  scorePricing,
} from "@/bench/benchmark";
import type { Vendor } from "@/models/types";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";
import { FormulaError } from "@/tariff/formula";
import { compile, type Program } from "@/tariff/program";
import { localAsk } from "./local-ask";

/** Rebuild docs/RESULTS.md from recorded model answers. No model is called, and all arithmetic runs again. */
const [book, schedules] = await Promise.all([loadKingsportBook(), loadKingsportSchedules()]);
const ask = localAsk("replay");
const outcomes = new Map<string, Outcome>();
for (const schedule of schedules) {
  outcomes.set(schedule.id, await proveSchedule({ ask, book, schedule, vendors: ["openai", "anthropic", "google"] }));
}

const gated: Judge = (id) => {
  const decision = outcomes.get(id)?.decision;
  return decision?.kind === "proven" ? decision.program : null;
};
const NOTHING: Program = { schedule: "none", quantities: [], charges: [], minimum: null, needs: [], rounding: {} };
const alone =
  (vendor: Vendor): Judge =>
  (id) => {
    const draft = outcomes.get(id)?.drafts.find((candidate) => candidate.vendor === vendor);
    if (!draft) return null;
    try {
      return compile(id, draft.firstAnswer);
    } catch (error) {
      if (error instanceof FormulaError) return NOTHING; // It was used and did not run, so it is wrong.
      throw error;
    }
  };

const approaches: [string, Judge][] = [
  ["Claude alone (claude-opus-5-6)", alone("anthropic")],
  ["Codex alone (gpt-6.3-astra)", alone("openai")],
  ["To The Cent", gated],
];
const bills = auditBills(schedules);
const row = (cells: (string | number)[]): string => `| ${cells.join(" | ")} |`;
const pricing = ({ right, wrong, noAnswer }: PricingScore) => [right, wrong, noAnswer];
const audit = (s: AuditScore) => [
  `${s.caught} of ${s.wrongBills}`,
  s.rightAmount,
  `${s.accused} of ${s.rightBills}`,
  s.noAnswer,
];

const describe = ({ decision, rounds }: Outcome): string => {
  if (decision.kind === "proven") {
    const { unwritten } = decision.record;
    return `Proven after ${rounds.length} rulings${unwritten ? `. Found an unstated rule: ${unwritten.input} is rounded ${unwritten.mode}` : ""}`;
  }
  if (decision.kind === "disputed")
    return `Disputed. The calculator departs from the price book in ${decision.explanation.departures.length} places`;
  return "Needs a person";
};

const calls = [...outcomes.values()].flatMap((outcome) => outcome.calls);
const minutes = calls.reduce((sum, { milliseconds }) => sum + milliseconds, 0) / 60_000;
const disputes = [...outcomes].flatMap(([id, { decision }]) =>
  decision.kind === "disputed"
    ? [
        `### ${schedules.find((schedule) => schedule.id === id)?.title ?? id}`,
        "",
        row(["Step", "Price book", "Calculator"]),
        row(["---", "---", "---"]),
        ...decision.explanation.departures.map(({ label, priceBook, calculator }) =>
          row([label, `\`${priceBook}\``, `\`${calculator}\``]),
        ),
        "",
      ]
    : [],
);

const report = `# Benchmark results

Made by \`bun scripts/benchmark.ts\` from the recorded model answers in \`data/recordings\`. The plan is in [BENCHMARK.md](BENCHMARK.md). It was written before these runs.

## Test 1: price ${bills.length} held-out bills to the cent

Whole-number demand:

${row(["Approach", "Right", "Wrong", "No answer"])}
${row(["---", "---", "---", "---"])}
${approaches.map(([name, judge]) => row([name, ...pricing(scorePricing(schedules, judge, hasWholeDemand))])).join("\n")}

Fractional demand:

${row(["Approach", "Right", "Wrong", "No answer"])}
${row(["---", "---", "---", "---"])}
${approaches.map(([name, judge]) => row([name, ...pricing(scorePricing(schedules, judge, (bill) => !hasWholeDemand(bill)))])).join("\n")}

## Test 2: find the wrong bills

The mistakes in these bills were planted by this project.

${row(["Approach", "Wrong bills caught", "With the right amount", "Right bills accused", "No answer"])}
${row(["---", "---", "---", "---", "---"])}
${approaches.map(([name, judge]) => row([name, ...audit(scoreAudit(bills, judge))])).join("\n")}

## What happened on each schedule

${row(["Schedule", "Outcome"])}
${row(["---", "---"])}
${schedules.map(({ id, title }) => row([title, outcomes.has(id) ? describe(outcomes.get(id) as Outcome) : ""])).join("\n")}

${disputes.length > 0 ? `## Where the calculator departs from the price book\n\nThe right-hand column reproduces every calibration answer of the calculator. It does not show which side is correct.\n\n${disputes.join("\n")}` : ""}
## Cost

${calls.length} model calls and ${minutes.toFixed(1)} minutes of model time for ${schedules.length} schedules. Reading happens once for each price book. Checking a bill afterwards uses no model.
`;
await writeFile("docs/RESULTS.md", report);
process.stdout.write(report);
