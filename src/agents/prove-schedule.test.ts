import { describe, expect, it } from "bun:test";
import type { Ask } from "@/models/ask";
import { ModelError, type Vendor } from "@/models/types";
import type { Schedule, WorkedExample } from "@/sources/kingsport";
import type { PriceBook } from "@/tariff/citations";
import { D } from "@/tariff/money";
import { price, type Reading } from "@/tariff/program";
import { proveSchedule } from "./prove-schedule";

const FLOOR = "No billing demand shall be less than 6 kW.";
const GENERATOR = "Customers with their own generator are billed for at least the contract demand.";
const book: PriceBook = {
  id: "test",
  title: "Test price book",
  pages: new Map([[1, `Small Power. Demand charge $2.00 per kW. ${FLOOR} ${GENERATOR}`]]),
};

/** The utility's answers, worked out by hand: $2.00 per kW, with at least 6 kW billed. */
const DEMANDS = ["0", "3", "6", "7", "20", "45", "80", "110", "9", "12"];
const CORRECT = ["12", "12", "12", "14", "40", "90", "160", "220", "18", "24"];
const schedule = (totals: string[]): Schedule => {
  const examples = DEMANDS.map(
    (kw, index): WorkedExample => ({
      id: `bill-${index}`,
      usage: { kw, contract_demand: "100" },
      lines: [],
      total: new D(totals[index] ?? "0"),
    }),
  );
  return { id: "small-power", title: "Small Power", calibration: examples, heldOut: [] };
};

const reading = (demand: string, quote = FLOOR): Reading => ({
  quantities: [{ name: "billing_kw", label: "Billing demand", formula: demand, cites: [{ page: 1, quote }] }],
  charges: [
    {
      part: "base",
      name: "demand",
      label: "Demand charge",
      formula: "billing_kw * 2.00",
      cites: [{ page: 1, quote: "$2.00 per kW" }],
    },
  ],
  minimum: [],
});
const RIGHT = reading("max(kw, 6)");
const NO_FLOOR = reading("kw");
const SHARED_MISTAKE = reading("max(kw, 6, contract_demand)");
const ruling = (fields: object) => ({ page: 1, quote: FLOOR, reason: "The page states a floor of 6 kW.", ...fields });

/** Each agent answers from its own list. Asking for more than the list holds fails the test. */
function scripted(answers: Partial<Record<Vendor, unknown[]>>): Ask {
  return async (vendor, request) => {
    const next =
      request.purpose === "reader.locate" && !(answers[vendor]?.[0] instanceof Error)
        ? { pages: [{ page: 1, why: "the rate" }] }
        : answers[vendor]?.shift();
    if (next === undefined) throw new Error(`${vendor} was asked for ${request.purpose} and had no answer left`);
    if (next instanceof Error) throw next;
    return {
      value: request.schema.parse(next),
      vendor,
      model: `${vendor}-model`,
      source: "live",
      milliseconds: 1,
      attempts: 1,
      inputTokens: 1,
      outputTokens: 1,
    };
  };
}
const run = (answers: Partial<Record<Vendor, unknown[]>>, totals = CORRECT) =>
  proveSchedule({
    ask: scripted(answers),
    book,
    schedule: schedule(totals),
    vendors: ["openai", "anthropic", "google"],
  });
const down = (vendor: Vendor) => new ModelError(`${vendor} is down`, vendor, false);

describe("proveSchedule", () => {
  it("sends a disagreement to the third vendor and repairs only the reader that was wrong", async () => {
    const outcome = await run({ openai: [RIGHT], anthropic: [NO_FLOOR, RIGHT], google: [ruling({ right: "first" })] });
    expect(outcome.decision.kind).toBe("proven");
    expect(outcome.rounds).toMatchObject([{ kind: "split", arbiter: "google", split: { usage: { kw: "0" } } }]);
    expect(outcome.drafts.map(({ reading: draft }) => draft)).toContainEqual(NO_FLOOR);
  });

  it("catches a mistake both readers share", async () => {
    const outcome = await run({
      openai: [SHARED_MISTAKE, RIGHT],
      anthropic: [SHARED_MISTAKE, RIGHT],
      google: [ruling({ wrong: "readings", quote: GENERATOR })],
    });
    expect(outcome.rounds).toMatchObject([{ kind: "contradicted", count: 9, outOf: 10 }]);
    expect(outcome.decision.kind).toBe("proven");
  });

  it("does not act on a quote that is not on the page", async () => {
    const outcome = await run({
      openai: [SHARED_MISTAKE],
      anthropic: [SHARED_MISTAKE],
      google: [ruling({ wrong: "readings", quote: "No floor applies to anyone." })],
    });
    expect(outcome.decision).toMatchObject({
      kind: "needs-person",
      reason: expect.stringContaining("not on the page"),
    });
  });

  it("calls the calculator disputed only after a change reproduces every answer", async () => {
    // This calculator charges $2.10 per kW where the page says $2.00.
    const overpriced = ["12.6", "12.6", "12.6", "14.7", "42", "94.5", "168", "231", "18.9", "25.2"];
    const wrongGuess = { changes: [{ step: "demand", formula: "billing_kw * 2.05", why: "A higher price" }] };
    const rightGuess = {
      changes: [
        { step: "demand", formula: "billing_kw * 2.10", why: "A higher price" },
        { step: "billing_kw", formula: "max(6, kw)", why: "A different order" },
      ],
    };
    const outcome = await run(
      {
        openai: [RIGHT, wrongGuess, down("openai")],
        anthropic: [RIGHT, rightGuess],
        google: [ruling({ wrong: "calculator" })],
      },
      overpriced,
    );
    if (outcome.decision.kind !== "disputed") throw new Error(`expected disputed, got ${outcome.decision.kind}`);
    const { departures, imitation, tests } = outcome.decision.explanation;
    expect(tests).toBe(2);
    expect(departures).toMatchObject([
      { step: "demand", priceBook: "billing_kw * 2.00", calculator: "billing_kw * 2.10" },
    ]);
    expect(price(imitation, { kw: "50" }).total.toString()).toBe("105");
  });

  it("asks a person when nothing explains the calculator", async () => {
    const guess = { changes: [{ step: "demand", formula: "billing_kw * 3", why: "A higher price" }] };
    const outcome = await run(
      { openai: [RIGHT, ...Array(5).fill(guess)], anthropic: [RIGHT], google: [ruling({ wrong: "calculator" })] },
      CORRECT.map((total, index) => String(Number(total) + index * index)),
    );
    expect(outcome.decision).toMatchObject({ kind: "needs-person" });
    expect(outcome.calls.filter(({ purpose }) => purpose === "investigator.test")).toHaveLength(5);
  });

  it("keeps the evidence when a repair cannot be supported", async () => {
    const invented = reading("max(kw, 7)");
    const outcome = await run({
      openai: [RIGHT],
      anthropic: [NO_FLOOR, invented, invented, invented],
      google: [ruling({ right: "first" })],
    });
    expect(outcome.decision).toMatchObject({ kind: "needs-person", reason: expect.stringContaining("number 7") });
    expect(outcome.rounds).toHaveLength(1);
    expect(outcome.calls.filter(({ purpose }) => purpose === "reader.repair")).toHaveLength(3);
  });

  it("uses the third vendor as a reader in an outage, and then has nobody left to arbitrate", async () => {
    const agreed = await run({ openai: [down("openai")], anthropic: [RIGHT], google: [RIGHT] });
    expect(agreed.decision).toMatchObject({ kind: "proven", record: { readers: ["anthropic", "google"] } });
    const split = await run({ openai: [down("openai"), down("openai")], anthropic: [RIGHT], google: [NO_FLOOR] });
    expect(split.decision).toMatchObject({ kind: "needs-person", reason: expect.stringContaining("openai is down") });
    expect(split.drafts).toHaveLength(2);
  });

  it("stops after the round limit", async () => {
    const outcome = await run({
      openai: Array(4).fill(SHARED_MISTAKE),
      anthropic: Array(4).fill(SHARED_MISTAKE),
      google: Array(3).fill(ruling({ wrong: "readings" })),
    });
    expect(outcome.decision).toMatchObject({ kind: "needs-person", reason: "No proof after 3 rulings" });
  });
});
