import { type Ask, createAsk } from "./ask";
import type { RecordingStore } from "./recording";
import { MODELS, type Transport, type Vendor } from "./types";

const silent = (vendor: Vendor): Transport => ({
  vendor,
  model: MODELS[vendor],
  send: () => Promise.reject(new Error("A replay never calls a model")),
});

/** The website never calls a model with somebody's login. It replays recorded answers and says so. */
export const replayAsk = (read: RecordingStore["read"]): Ask =>
  createAsk(
    { openai: silent("openai"), anthropic: silent("anthropic"), google: silent("google") },
    {
      mode: "replay",
      recordings: { read, write: () => Promise.reject(new Error("A replay never records")) },
      timeoutMs: 1,
      attempts: 1,
      backoffMs: 0,
    },
  );
