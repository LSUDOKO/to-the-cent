import { proveSchedule } from "@/agents/prove-schedule";
import type { ProvenSchedule } from "@/bench/approaches";
import type { ProvenPrograms } from "@/cases/explain";
import { type Ask, createAsk } from "@/models/ask";
import { claudeCli, codexCli, geminiCli } from "@/models/cli";
import { Recordings } from "@/models/recordings";
import type { ProvenProgram } from "@/proof/prove";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";

/** The website never calls a model with somebody's login. It replays recorded answers and says so. */
export const recordedAsk: Ask = createAsk(
  { openai: codexCli(), anthropic: claudeCli(), google: geminiCli() },
  { mode: "replay", recordings: new Recordings("data/recordings"), timeoutMs: 1, attempts: 1, backoffMs: 0 },
);

/**
 * A stored proof is never trusted. When the server starts, every proof runs again from the recorded
 * answers, and only that run can produce a `ProvenProgram`.
 */
export const loadShelf = (): Promise<ProvenSchedule[]> => {
  globalThis.provenShelf ??= proveAll().catch((error: unknown) => {
    globalThis.provenShelf = undefined; // Try again on the next request instead of failing until a restart.
    throw error;
  });
  return globalThis.provenShelf;
};

declare global {
  /** Next.js loads this file once for startup and once for the pages. Both must share one set of proofs. */
  var provenShelf: Promise<ProvenSchedule[]> | undefined;
}

async function proveAll(): Promise<ProvenSchedule[]> {
  const [book, schedules] = await Promise.all([loadKingsportBook(), loadKingsportSchedules()]);
  return Promise.all(
    schedules.map(async (schedule) => ({
      schedule,
      outcome: await proveSchedule({ ask: recordedAsk, book, schedule, vendors: ["openai", "anthropic", "google"] }),
    })),
  );
}

/** Names people know, for the ids that cases are stored under. */
export async function loadTitles(): Promise<ReadonlyMap<string, string>> {
  return new Map((await loadShelf()).map(({ schedule: { id, title } }) => [id, title]));
}

export async function loadPrograms(): Promise<ProvenPrograms> {
  const proven = (await loadShelf()).flatMap(({ schedule, outcome }): [string, ProvenProgram][] =>
    outcome.decision.kind === "proven" ? [[schedule.id, outcome.decision.program]] : [],
  );
  return new Map(proven);
}
