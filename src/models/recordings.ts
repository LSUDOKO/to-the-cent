import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ModelRequest, RawReply, Vendor } from "./types";

export interface Recording extends RawReply {
  purpose: string;
  vendor: Vendor;
  recordedAt: string;
  milliseconds: number;
}

/** The key covers everything the model saw, so editing a prompt can never replay a stale answer. */
export const recordingKey = (vendor: Vendor, request: ModelRequest<unknown>, jsonSchema: object): string =>
  createHash("sha256")
    .update(JSON.stringify([vendor, request.effort, request.system, request.prompt, jsonSchema]))
    .digest("hex")
    .slice(0, 24);

export class Recordings {
  constructor(private readonly directory: string) {}

  private path(key: string): string {
    return join(this.directory, `${key}.json`);
  }

  async read(key: string): Promise<Recording | null> {
    try {
      return JSON.parse(await readFile(this.path(key), "utf8")) as Recording;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async write(key: string, recording: Recording): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const temporary = `${this.path(key)}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify(recording, null, 1)}\n`);
    await rename(temporary, this.path(key));
  }
}
