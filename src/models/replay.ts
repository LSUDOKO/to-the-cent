import { type Ask, createAsk } from "./ask";
import type { RecordingStore } from "./recording";
import { MODELS, ModelError, type Transport, type Vendor } from "./types";

const silent = (vendor: Vendor): Transport => ({
  vendor,
  model: MODELS[vendor],
  send: () => Promise.reject(new Error("A replay never calls a model")),
});

/** Answers only what was recorded. The website never calls a model with somebody's login. */
export const replayAsk = (read: RecordingStore["read"]): Ask =>
  createAsk(
    { openai: silent("openai"), anthropic: silent("anthropic"), google: silent("google") },
    { mode: "replay", recordings: { ...NO_RECORDINGS, read }, timeoutMs: 1, attempts: 1, backoffMs: 0 },
  );

export const NO_RECORDINGS: RecordingStore = {
  read: async () => null,
  write: () => Promise.reject(new Error("Nothing is recorded here")),
};

/** A recorded answer if there is one for exactly this question, else a live one from another model. */
export const recordedFirst =
  (recorded: Ask, live: Ask, vendor: Vendor): Ask =>
  async (first, request) => {
    try {
      return await recorded(first, request);
    } catch (error) {
      if (!(error instanceof ModelError)) throw error;
      return live(vendor, request);
    }
  };
