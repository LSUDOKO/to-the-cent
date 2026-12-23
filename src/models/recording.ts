import { createHash } from "node:crypto";
import type { ModelRequest, RawReply, Vendor } from "./types";

export interface Recording extends RawReply {
  purpose: string;
  vendor: Vendor;
  recordedAt: string;
  milliseconds: number;
}

export interface RecordingStore {
  read(key: string): Promise<Recording | null>;
  write(key: string, recording: Recording): Promise<void>;
}

/** The key covers everything the model saw, so editing a prompt can never replay a stale answer. */
export const recordingKey = (model: string, request: ModelRequest<unknown>, jsonSchema: object): string =>
  createHash("sha256")
    .update(JSON.stringify([model, request.effort, request.system, request.prompt, jsonSchema]))
    .digest("hex")
    .slice(0, 24);
