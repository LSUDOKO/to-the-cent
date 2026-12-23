import { proveSchedule } from "@/agents/prove-schedule";
import type { ProvenSchedule } from "@/bench/approaches";
import { Recordings } from "@/models/recordings";
import { replayAsk } from "@/models/replay";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";

const recordings = new Recordings("data/recordings");
export const recordedAsk = replayAsk((key) => recordings.read(key));

let shelf: Promise<ProvenSchedule[]> | undefined;

/**
 * Every proof, run again in full from the recorded answers. Pages are built from this, so a build
 * fails or shows the truth. It never shows a stored result.
 */
export const loadShelf = (): Promise<ProvenSchedule[]> => {
  shelf ??= proveAll();
  return shelf;
};

export async function proveAll(): Promise<ProvenSchedule[]> {
  const [book, schedules] = await Promise.all([loadKingsportBook(), loadKingsportSchedules()]);
  return Promise.all(
    schedules.map(async (schedule) => ({
      schedule,
      outcome: await proveSchedule({ ask: recordedAsk, book, schedule, vendors: ["openai", "anthropic", "google"] }),
    })),
  );
}

/** Names people know, for the ids that cases are stored under. */
export async function loadTitles(): Promise<Record<string, string>> {
  return Object.fromEntries((await loadShelf()).map(({ schedule: { id, title } }) => [id, title]));
}
