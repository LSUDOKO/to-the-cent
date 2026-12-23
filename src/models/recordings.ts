import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Recording, RecordingStore } from "./recording";

/** One file for each answer, so a recording can be read and compared like any other text. */
export class Recordings implements RecordingStore {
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
