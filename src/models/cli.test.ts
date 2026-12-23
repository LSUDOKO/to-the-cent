import { expect, it } from "bun:test";
import { tmpdir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { run } from "./cli";
import { ModelError } from "./types";

const shell = (script: string, milliseconds: number) =>
  run({
    vendor: "openai",
    command: "sh",
    args: ["-c", script],
    input: "",
    cwd: tmpdir(),
    signal: AbortSignal.timeout(milliseconds),
  });

const isRunning = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

it("stops the helpers a CLI started when the call runs out of time", async () => {
  const pidFile = `${tmpdir()}/ttc-helper-${crypto.randomUUID()}`;
  await expect(shell(`sleep 30 & echo $! > ${pidFile}; wait`, 300)).rejects.toThrow(/ran out of time/);
  const helper = Number(await Bun.file(pidFile).text());
  await Bun.file(pidFile).delete();
  for (let tries = 0; isRunning(helper) && tries < 20; tries++) await sleep(50);
  expect(isRunning(helper)).toBe(false);
});

it("returns what the command printed, and explains a failure", async () => {
  expect(await shell("echo ok", 5000)).toBe("ok\n");
  expect(await shell("echo broken >&2; exit 3", 5000).catch((error: unknown) => error)).toBeInstanceOf(ModelError);
});
