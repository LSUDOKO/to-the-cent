import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { type RecordingStore, recordingKey } from "./recording";
import { vendorSchema } from "./schema";
import { ModelError, type ModelRequest, NoIndependentVendor, type Reply, type Transport, type Vendor } from "./types";

export interface AskOptions {
  /** live: always call. record: use a saved answer, else call and save. replay: saved answers only. */
  mode: "live" | "record" | "replay";
  recordings: RecordingStore;
  timeoutMs: number;
  attempts: number;
  backoffMs: number;
}

export type Ask = <T>(vendor: Vendor, request: ModelRequest<T>) => Promise<Reply<T>>;

export function createAsk(transports: Partial<Record<Vendor, Transport>>, options: AskOptions): Ask {
  return async <T>(vendor: Vendor, request: ModelRequest<T>): Promise<Reply<T>> => {
    const jsonSchema = vendorSchema(request.schema);
    const transport = transports[vendor];
    if (!transport) throw new ModelError(`${vendor} is not configured`, vendor, false);
    const key = recordingKey(transport.model, request, jsonSchema);
    if (options.mode !== "live") {
      const saved = await options.recordings.read(key);
      if (saved) {
        const { model, milliseconds, inputTokens, outputTokens } = saved;
        return {
          value: request.schema.parse(saved.json),
          vendor,
          model,
          source: "recorded",
          milliseconds,
          attempts: 1,
          inputTokens,
          outputTokens,
        };
      }
      if (options.mode === "replay")
        throw new ModelError(`No recorded answer for ${request.purpose} (${vendor}, ${key})`, vendor, false);
    }

    let prompt = request.prompt;
    let failure: unknown;
    for (let attempt = 1; attempt <= options.attempts; attempt++) {
      if (attempt > 1) await sleep(options.backoffMs * 2 ** (attempt - 2));
      const started = performance.now();
      try {
        const raw = await transport.send({ ...request, prompt }, jsonSchema, AbortSignal.timeout(options.timeoutMs));
        const milliseconds = Math.round(performance.now() - started);
        const parsed = request.schema.safeParse(raw.json);
        if (!parsed.success) {
          // Tell the model what was wrong. The same prompt would likely fail the same way.
          prompt = `${request.prompt}\n\nYour previous answer was rejected:\n${z.prettifyError(parsed.error)}\nAnswer again and fix this.`;
          throw new ModelError(
            `${vendor} returned an answer of the wrong shape: ${z.prettifyError(parsed.error)}`,
            vendor,
            true,
          );
        }
        if (options.mode === "record") {
          await options.recordings.write(key, {
            ...raw,
            purpose: request.purpose,
            vendor,
            milliseconds,
            recordedAt: new Date().toISOString(),
          });
        }
        return {
          value: parsed.data,
          vendor,
          model: raw.model,
          source: "live",
          milliseconds,
          attempts: attempt,
          inputTokens: raw.inputTokens,
          outputTokens: raw.outputTokens,
        };
      } catch (error) {
        failure = error;
        if (error instanceof ModelError && !error.retryable) break;
      }
    }
    if (failure instanceof ModelError) throw failure;
    throw new ModelError(
      `${vendor} failed: ${failure instanceof Error ? failure.message : String(failure)}`,
      vendor,
      true,
      { cause: failure },
    );
  };
}

/**
 * Try vendors in order and skip any in `exclude`. Callers that need independence pass the vendors
 * already used, so an outage can never quietly turn a second opinion into the first one again.
 */
export async function askFirstAvailable<T>(
  ask: Ask,
  order: readonly Vendor[],
  exclude: ReadonlySet<Vendor>,
  request: ModelRequest<T>,
): Promise<Reply<T>> {
  const failures: string[] = [];
  for (const vendor of order) {
    if (exclude.has(vendor)) continue;
    try {
      return await ask(vendor, request);
    } catch (error) {
      if (!(error instanceof ModelError)) throw error;
      failures.push(error.message);
    }
  }
  throw new NoIndependentVendor(`No independent vendor could answer ${request.purpose}. ${failures.join(" ")}`);
}
