import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { type AskOptions, askFirstAvailable, createAsk } from "./ask";
import { Recordings } from "./recordings";
import { vendorSchema } from "./schema";
import { ModelError, type ModelRequest, type Transport, type Vendor } from "./types";

const schema = z.object({ page: z.number().int().min(1), type: z.string().min(2) });
const request: ModelRequest<z.infer<typeof schema>> = {
  purpose: "test",
  system: "s",
  prompt: "p",
  schema,
  effort: "low",
};
const good = { page: 3, type: "ok" };

/** A transport that plays a script: a value is an answer, an Error is a failure. */
function scripted(vendor: Vendor, script: unknown[]) {
  const prompts: string[] = [];
  const transport: Transport = {
    vendor,
    model: `${vendor}-model`,
    async send(sent) {
      prompts.push(sent.prompt);
      const next = script.shift();
      if (next instanceof Error) throw next;
      return { json: next, model: `${vendor}-model`, inputTokens: 1, outputTokens: 1 };
    },
  };
  return { transport, prompts };
}

let folder: string;
let options: AskOptions;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ttc-test-"));
  options = { mode: "live", recordings: new Recordings(folder), timeoutMs: 1000, attempts: 3, backoffMs: 1 };
});
afterEach(() => rm(folder, { recursive: true, force: true }));

describe("ask", () => {
  it("retries a vendor failure and reports how many attempts it took", async () => {
    const { transport } = scripted("openai", [new Error("socket hang up"), good]);
    expect(await createAsk({ openai: transport }, options)("openai", request)).toMatchObject({
      value: good,
      attempts: 2,
      source: "live",
    });
  });
  it("tells the model what was wrong with a malformed answer", async () => {
    const { transport, prompts } = scripted("openai", [{ page: 0, type: "ok" }, good]);
    await createAsk({ openai: transport }, options)("openai", request);
    expect(prompts[1]).toMatch(/previous answer was rejected[\s\S]*page/);
  });
  it("gives up after the attempt limit, and at once when a retry cannot help", async () => {
    const flaky = scripted("openai", [new Error("a"), new Error("b"), new Error("c"), good]);
    await expect(createAsk({ openai: flaky.transport }, options)("openai", request)).rejects.toThrow(
      /openai failed: c/,
    );
    const missing = scripted("google", [new ModelError("agy is not installed", "google", false), good]);
    await expect(createAsk({ google: missing.transport }, options)("google", request)).rejects.toThrow(/not installed/);
    expect(missing.prompts).toHaveLength(1);
  });
  it("replays a recorded answer, labels it, and never calls out", async () => {
    const live = scripted("anthropic", [good]);
    await createAsk({ anthropic: live.transport }, { ...options, mode: "record" })("anthropic", request);
    const replay = createAsk({ anthropic: scripted("anthropic", []).transport }, { ...options, mode: "replay" });
    expect(await replay("anthropic", request)).toMatchObject({ value: good, source: "recorded" });
    await expect(replay("anthropic", { ...request, prompt: "changed" })).rejects.toThrow(/No recorded answer/);
  });
});

describe("independence", () => {
  it("skips excluded vendors during an outage, and fails rather than reuse one", async () => {
    const calls: Vendor[] = [];
    const ask = createAsk(
      {
        openai: scripted("openai", [good]).transport,
        google: scripted("google", [new ModelError("down", "google", false)]).transport,
      },
      options,
    );
    const tracked: typeof ask = (vendor, sent) => {
      calls.push(vendor);
      return ask(vendor, sent);
    };
    await expect(askFirstAvailable(tracked, ["google", "openai"], new Set(["openai"]), request)).rejects.toThrow(
      /No independent vendor/,
    );
    expect(calls).toEqual(["google"]);
  });
});

it("keeps a property that happens to share a name with a dropped keyword", () => {
  const slim = vendorSchema(z.object({ minimum: z.number().min(5) })) as { properties: Record<string, object> };
  expect(slim.properties.minimum).toEqual({ type: "number" });
});
