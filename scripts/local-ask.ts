import { type Ask, createAsk } from "@/models/ask";
import { claudeCli, codexCli, geminiCli } from "@/models/cli";
import { Recordings } from "@/models/recordings";

/**
 * All three vendors through the logins on this machine. A normal answer takes 10 to 45 seconds.
 * Some Codex calls never answer at all, so a short limit with more tries beats a long wait.
 */
export const localAsk = (mode: "record" | "replay"): Ask =>
  createAsk(
    { openai: codexCli(), anthropic: claudeCli(), google: geminiCli() },
    { mode, recordings: new Recordings("data/recordings"), timeoutMs: 90_000, attempts: 4, backoffMs: 1000 },
  );
