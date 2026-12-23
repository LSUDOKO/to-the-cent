import { proveSchedule } from "@/agents/prove-schedule";
import { advance, openCase } from "@/cases/flow";
import { CaseStore } from "@/cases/store";
import type { ProvenProgram } from "@/proof/prove";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";
import { exampleOf, readBillForm } from "@/web/bill-form";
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
  investigator: { ask: localAsk("record"), vendor: "anthropic", mostTests: 5 } as const,
};
const known = [...new Set([...programs.values()].flatMap(({ needs }) => needs))];
await Promise.all(
  schedules.map(async (schedule) => {
    const program = programs.get(schedule.id);
    if (!program) return;
    const { usage, billed } = readBillForm({}, exampleOf(schedule), program.needs, known);
    const ref = { tenant: "examples", caseId: schedule.id };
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
    process.stdout.write(`${schedule.id}: ${state.status} ${causes}\n`);
  }),
);
