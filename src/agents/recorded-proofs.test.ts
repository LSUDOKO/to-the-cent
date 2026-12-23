import { expect, it } from "bun:test";
import { Published, toPublish } from "@/api/published";
import published from "@/api/published.json";
import { matchesToTheCent } from "@/tariff/money";
import { price } from "@/tariff/program";
import { loadShelf } from "@/web/shelf";

/** The website's API uses a file made from these proofs. It must be the file that this code makes. */
it("publishes exactly what these proofs give", async () => {
  const files = [...new Bun.Glob("*.json").scanSync("data/recordings")].sort();
  const recordings = await Promise.all(
    files.map(async (file) => [file.replace(".json", ""), await Bun.file(`data/recordings/${file}`).json()]),
  );
  expect(toPublish(await loadShelf(), Object.fromEntries(recordings))).toEqual(Published.parse(published));
}, 180_000);

/** The published results, checked again on every change from the recorded answers. No model is called. */
it("reaches the published result on all twelve schedules", async () => {
  const results = (await loadShelf()).map(({ schedule, outcome: { decision } }) => {
    if (decision.kind === "needs-person") return [schedule.id, decision.kind, 0];
    const program = decision.kind === "proven" ? decision.program : decision.explanation.imitation;
    const right = schedule.heldOut.filter(({ usage, total }) => matchesToTheCent(price(program, usage).total, total));
    return [schedule.id, decision.kind, right.length];
  });
  expect(results).toEqual([
    ["sgs", "proven", 20],
    ["mgs-secondary", "proven", 20],
    ["mgs-primary", "proven", 20],
    ["gs-tod", "proven", 20],
    ["lgs-secondary", "proven", 20],
    ["lgs-primary", "proven", 20],
    ["lgs-transmission", "proven", 20],
    ["ip-secondary", "disputed", 20],
    ["ip-primary", "disputed", 18],
    ["ip-transmission", "disputed", 20],
    ["ehg", "disputed", 20],
    ["church", "proven", 20],
  ]);
}, 180_000);
