import { expect, it } from "bun:test";
import { loadKingsportBook, loadKingsportSchedules } from "@/sources/kingsport";
import { matchesToTheCent } from "@/tariff/money";
import { price } from "@/tariff/program";
import { localAsk } from "../../scripts/local-ask";
import { proveSchedule } from "./prove-schedule";

/** The published results, checked again on every change from the recorded answers. No model is called. */
it("reaches the published result on all twelve schedules", async () => {
  const [book, schedules] = await Promise.all([loadKingsportBook(), loadKingsportSchedules()]);
  const ask = localAsk("replay");
  const results = await Promise.all(
    schedules.map(async (schedule) => {
      const { decision } = await proveSchedule({ ask, book, schedule, vendors: ["openai", "anthropic", "google"] });
      if (decision.kind === "needs-person") return [schedule.id, decision.kind, 0];
      const program = decision.kind === "proven" ? decision.program : decision.explanation.imitation;
      const right = schedule.heldOut.filter(({ usage, total }) => matchesToTheCent(price(program, usage).total, total));
      return [schedule.id, decision.kind, right.length];
    }),
  );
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
}, 60_000);
