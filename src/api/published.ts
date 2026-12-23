import { z } from "zod";
import type { ProvenSchedule } from "@/bench/approaches";
import type { ProvenPrograms } from "@/cases/explain";
import type { Recording, RecordingStore } from "@/models/recording";
import { publish, restore } from "@/proof/prove";
import { D } from "@/tariff/money";
import { Reading, USAGE_NAMES, type UsageName } from "@/tariff/program";

const Name = z.enum(Object.keys(USAGE_NAMES) as UsageName[]);
export const Published = z.object({
  schedules: z.array(
    z.object({
      id: z.string(),
      program: z.object({
        schedule: z.string(),
        reading: Reading,
        rounding: z.partialRecord(Name, z.enum(["nearest", "up", "down"])),
      }),
      examples: z.array(z.object({ usage: z.partialRecord(Name, z.string()), total: z.string() })),
    }),
  ),
  recordings: z.record(
    z.string(),
    z.object({
      json: z.unknown(),
      model: z.string(),
      inputTokens: z.number().nullable(),
      outputTokens: z.number().nullable(),
      purpose: z.string(),
      vendor: z.enum(["openai", "anthropic", "google"]),
      recordedAt: z.string(),
      milliseconds: z.number(),
    }),
  ),
});
export type Published = z.infer<typeof Published>;

/** The steps that agents take in a customer's case. The readers' answers stay in the repository. */
const CASE_STEPS = new Set(["bill.investigate", "letter.write"]);

/** Everything the API needs from a build: the proven programs, the answers they must give, and the letters. */
export function toPublish(
  proofs: readonly ProvenSchedule[],
  recordings: Readonly<Record<string, Recording>>,
): Published {
  return {
    schedules: proofs.flatMap(({ schedule, outcome }) =>
      outcome.decision.kind === "proven"
        ? [
            {
              id: schedule.id,
              program: publish(outcome.decision.program),
              examples: schedule.calibration.map(({ usage, total }) => ({ usage, total: total.toString() })),
            },
          ]
        : [],
    ),
    recordings: Object.fromEntries(Object.entries(recordings).filter(([, { purpose }]) => CASE_STEPS.has(purpose))),
  };
}

/** Throws if a program no longer gives the utility's own answers, so a damaged build cannot start. */
export function openPublished(file: unknown): { programs: ProvenPrograms; readRecording: RecordingStore["read"] } {
  const { schedules, recordings } = Published.parse(file);
  const programs = new Map(
    schedules.map(({ id, program, examples }) => [
      id,
      restore(
        program,
        examples.map(({ usage, total }) => ({ usage, total: new D(total) })),
      ),
    ]),
  );
  return { programs, readRecording: async (key) => recordings[key] ?? null };
}
