import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelError, type RawReply, type Transport, type Vendor } from "./types";

/**
 * Local transports. They use the logins already on this machine (Codex with ChatGPT, Claude Code,
 * Gemini through agy), so no API key is needed to develop or to run the benchmark. Each call runs
 * in an empty folder with tools off or read-only, and without the user's own settings.
 */
async function inEmptyFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), "ttc-model-"));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

interface Command {
  vendor: Vendor;
  command: string;
  args: string[];
  input: string;
  cwd: string;
  signal: AbortSignal;
}

/** Runs in its own process group, because these CLIs start helpers that outlive their launcher. */
export function run({ vendor, command, args, input, cwd, signal }: Command): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const stopGroup = () => {
      if (child.pid === undefined || child.exitCode !== null) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
      reject(new ModelError(`${command} ran out of time`, vendor, true));
    };
    if (signal.aborted) stopGroup();
    else signal.addEventListener("abort", stopGroup, { once: true });

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      const missing = error.code === "ENOENT";
      const message = missing ? `${command} is not installed` : `${command} stopped: ${error.message}`;
      reject(new ModelError(message, vendor, !missing, { cause: error }));
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", stopGroup);
      if (code === 0) resolve(stdout);
      else reject(new ModelError(`${command} exited with ${code}: ${stderr.trim().slice(-300)}`, vendor, true));
    });
    child.stdin.on("error", () => {}); // The close handler reports why the process went away.
    child.stdin.end(input);
  });
}

function parse(vendor: Vendor, text: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    throw new ModelError(`${vendor} did not return JSON`, vendor, true, { cause: error });
  }
}

const count = (value: unknown): number => (typeof value === "number" ? value : 0);

/**
 * Readers need no tools. With them on, Codex can wander for minutes, and text hidden in a price
 * book could ask it to open local files. The sandbox stops writes, not reads.
 */
const CODEX_TOOLS_OFF = ["shell_tool", "unified_exec", "apps", "plugins", "hooks", "multi_agent"].flatMap((feature) => [
  "--disable",
  feature,
]);

export function codexCli(model: string | null = null): Transport {
  return {
    vendor: "openai",
    send: (request, jsonSchema, signal) =>
      inEmptyFolder(async (folder): Promise<RawReply> => {
        const schemaFile = join(folder, "schema.json");
        const answerFile = join(folder, "answer.json");
        await writeFile(schemaFile, JSON.stringify(jsonSchema));
        const args = [
          "exec",
          "--ephemeral",
          "--skip-git-repo-check",
          "--ignore-user-config",
          "--ignore-rules",
          "--sandbox",
          "read-only",
          "--json",
          ...CODEX_TOOLS_OFF,
          "-c",
          `model_reasoning_effort="${request.effort}"`,
          "--output-schema",
          schemaFile,
          "-o",
          answerFile,
          ...(model ? ["-m", model] : []),
          "-",
        ];
        const events = await run({
          vendor: "openai",
          command: "codex",
          args,
          input: `${request.system}\n\n${request.prompt}`,
          cwd: folder,
          signal,
        });
        const usage = events
          .split("\n")
          .filter((line) => line.includes('"turn.completed"'))
          .map((line) => parse("openai", line).usage as Record<string, unknown>)
          .at(-1);
        return {
          json: parse("openai", await readFile(answerFile, "utf8")),
          model: model ?? "codex default",
          inputTokens: count(usage?.input_tokens) || null,
          outputTokens: count(usage?.output_tokens) || null,
        };
      }),
  };
}

export function claudeCli(model = "opus"): Transport {
  return {
    vendor: "anthropic",
    send: (request, jsonSchema, signal) =>
      inEmptyFolder(async (folder): Promise<RawReply> => {
        const args = [
          "-p",
          "--model",
          model,
          "--effort",
          request.effort,
          "--output-format",
          "json",
          "--tools",
          "",
          "--setting-sources",
          "",
          "--strict-mcp-config",
          "--disable-slash-commands",
          "--no-session-persistence",
          "--system-prompt",
          request.system,
          "--json-schema",
          JSON.stringify(jsonSchema),
        ];
        const reply = parse(
          "anthropic",
          await run({ vendor: "anthropic", command: "claude", args, input: request.prompt, cwd: folder, signal }),
        );
        if (reply.structured_output === undefined)
          throw new ModelError("claude returned no structured answer", "anthropic", true);
        const usage = (reply.usage ?? {}) as Record<string, unknown>;
        const input =
          count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens);
        return {
          json: reply.structured_output,
          model: Object.keys((reply.modelUsage ?? {}) as object)[0] ?? model,
          inputTokens: input || null,
          outputTokens: count(usage.output_tokens) || null,
        };
      }),
  };
}

export function geminiCli(model: string | null = null): Transport {
  return {
    vendor: "google",
    send: (request, jsonSchema, signal) =>
      inEmptyFolder(async (folder): Promise<RawReply> => {
        const args = [
          "-p",
          `${request.system}\n\n${request.prompt}`,
          "--mode",
          "plan",
          "--effort",
          request.effort,
          "--output-format",
          "json",
          "--json-schema",
          JSON.stringify(jsonSchema),
          ...(model ? ["--model", model] : []),
        ];
        const reply = parse(
          "google",
          await run({ vendor: "google", command: "agy", args, input: "", cwd: folder, signal }),
        );
        if (reply.structured_output === undefined)
          throw new ModelError("agy returned no structured answer", "google", true);
        const usage = (reply.usage ?? {}) as Record<string, unknown>;
        return {
          json: reply.structured_output,
          model: model ?? "agy default",
          inputTokens: count(usage.input_tokens) || null,
          outputTokens: count(usage.output_tokens) || null,
        };
      }),
  };
}
