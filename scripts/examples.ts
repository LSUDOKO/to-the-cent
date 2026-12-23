import { proveSchedule } from "@/agents/prove-schedule";
import { advance, openCase } from "@/cases/flow";
import { CaseStore } from "@/cases/store";
import type { ProvenProgram } from "@/proof/prove";
import { loadKingsportBook, loadKingsportSchedules, type Schedule } from "@/sources/kingsport";
import { exampleOf, type Fields, readBillForm, WRONG_COLUMN } from "@/web/bill-form";
import { localAsk } from "./local-ask";

/** Run the website's example bills through live agents once, so the site can replay their letters. */
const [book, schedules] = await Promise.all([loadKingsportBook(), loadKingsportSchedules()]);
const programs = new Map<string, ProvenProgram>();
for (const schedule of schedules) {
  const vendors = ["openai", "anthropic", "google"] as const;
  const { decision } = await proveSchedule({ ask: localAsk("replay"), book, schedule, vendors: [...vendors] });
  if (decision.kind === "proven") programs.set(schedule.id, decision.program);
}
const sql = new Bun.SQL("sqlite://:memory:");
await sql.file("migrations/0001_case_events.sql");
const tools = {
  store: new CaseStore(sql),
  programs,
  investigator: { ask: localAsk("record"), vendor: "anthropic", mostTests: 4 } as const,
};
const known = [...new Set([...programs.values()].flatMap(({ needs }) => needs))];
async function record(name: string, schedule: Schedule, fields: Fields): Promise<void> {
  const program = programs.get(schedule.id);
  if (!program) return;
  const { usage, billed } = readBillForm(fields, exampleOf(schedule), program.needs, known);
  const ref = { tenant: "examples", caseId: name };
  await openCase(tools, ref, {
    account: "EXAMPLE-0001",
    schedule: schedule.id,
    month: "2026-11",
    usage,
    billed,
    estimated: false,
  });
  const { state } = await advance(tools, ref);
  const causes = "causes" in state ? state.causes.map((cause) => JSON.stringify(cause)).join(" ") : "";
  process.stdout.write(`${name}: ${state.status} ${causes}\n`);
}
await Promise.all(
  schedules.flatMap((schedule) => [
    record(schedule.id, schedule, {}),
    ...(schedule.id === WRONG_COLUMN.schedule ? [record("wrong-column", schedule, WRONG_COLUMN)] : []),
  ]),
);
