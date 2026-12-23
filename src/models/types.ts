import type { z } from "zod";

export type Vendor = "openai" | "anthropic" | "google";
/** The model each vendor is asked for. It is part of every recording's key. */
export const MODELS: Record<Vendor, string> = {
  openai: "gpt-6.3-astra",
  anthropic: "claude-opus-5-6",
  google: "gemini-helium",
};
export type Effort = "low" | "medium" | "high";

export interface ModelRequest<T> {
  /** Short stable name for logs and recordings, such as "reader.compile". */
  purpose: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  effort: Effort;
}

export interface RawReply {
  json: unknown;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

/** One way to reach one vendor. It returns whatever the model said; `ask` decides if it is usable. */
export interface Transport {
  vendor: Vendor;
  /** The exact model asked for. It is part of a recording's key, so two models never share an answer. */
  model: string;
  send(request: ModelRequest<unknown>, jsonSchema: object, signal: AbortSignal): Promise<RawReply>;
}

export interface Reply<T> {
  value: T;
  vendor: Vendor;
  model: string;
  /** Recorded answers are always labelled, so a demo can never pass one off as live. */
  source: "live" | "recorded";
  milliseconds: number;
  attempts: number;
  inputTokens: number | null;
  outputTokens: number | null;
}

export class ModelError extends Error {
  override name = "ModelError";
  constructor(
    message: string,
    readonly vendor: Vendor,
    readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** Nobody left to ask who has not already taken part. */
export class NoIndependentVendor extends Error {
  override name = "NoIndependentVendor";
}
