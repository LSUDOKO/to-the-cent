import { readdir } from "node:fs/promises";
import { toPublish } from "@/api/published";
import { proveAll } from "@/web/shelf";

/** Runs every proof in full and writes what the API may use. The build runs this first. */
const files = await readdir("data/recordings");
const recordings = await Promise.all(
  files.sort().map(async (file) => [file.replace(".json", ""), await Bun.file(`data/recordings/${file}`).json()]),
);
const published = toPublish(await proveAll(), Object.fromEntries(recordings));
await Bun.write("src/api/published.json", `${JSON.stringify(published, null, 1)}\n`);
process.stdout.write(`${published.schedules.length} proven schedules, ${recordings.length} recordings read\n`);
