import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { SQL } from "bun";
import type { Ask } from "@/models/ask";
import { ModelError, type ModelRequest } from "@/models/types";
import { type ProvenProgram, prove } from "@/proof/prove";
import { D } from "@/tariff/money";
import { compile } from "@/tariff/program";
import type { Bill } from "./case";
import { advance, decide, type FlowTools, openCase, recordCredit } from "./flow";
import { CaseStore } from "./store";

/** Two small schedules proven the normal way, from answers worked out by hand. */
function proven(schedule: string, service: number, perKw: number): ProvenProgram {
  const program = compile(schedule, {
    quantities: [],
    charges: [
      {
        part: "base",
        name: "service",
        label: "Service charge",
        formula: String(service),
        cites: [{ page: 1, quote: `$${service} per month` }],
      },
      {
        part: "base",
        name: "demand",
        label: "Demand charge",
        formula: `kw * ${perKw}`,
        cites: [{ page: 1, quote: `$${perKw} per kW, or $2.50 at primary voltage` }],
      },
    ],
    minimum: [],
  });
  const examples = [1, 2, 3, 4, 5, 6, 7, 8].map((kw) => ({
    id: String(kw),
    usage: { kw: String(kw) },
    lines: [],
    total: new D(service + kw * perKw),
  }));
  const verdict = prove({ vendor: "openai", program }, { vendor: "anthropic", program }, examples);
  if (verdict.kind !== "proven") throw new Error("the test schedule should prove");
  return verdict.program;
}
const programs = new Map([
  ["small", proven("small", 10, 2)],
  ["large", proven("large", 50, 3.5)],
]);

const ACCOUNT = "ACCT-778812";
const bill = (fields: Partial<Bill>): Bill => ({
  account: ACCOUNT,
  schedule: "small",
  month: "2026-11",
  usage: { kw: "40" },
  billed: "90",
  estimated: false,
  ...fields,
});
const goodLetter = (difference: string) => ({
  letter: `Re: account [ACCOUNT]. The bill for 2026-11 is higher than your price book gives. Please review it and credit the difference of ${difference} to the account. Thank you for your help. [NAME]`,
});

const ref = { tenant: "school-district", caseId: "case-1" };
let sql: SQL;
let store: CaseStore;
let prompts: string[];
let answers: Record<string, unknown[]>;
let tools: FlowTools;

const ask: Ask = async <T>(vendor: "openai" | "anthropic" | "google", request: ModelRequest<T>) => {
  prompts.push(`${request.system}\n${request.prompt}`);
  const next = answers[request.purpose]?.shift();
  if (next === undefined) throw new Error(`Nobody expected ${request.purpose}`);
  if (next instanceof Error) throw next;
  const value = request.schema.parse(next);
  return { value, vendor, model: "m", source: "live", milliseconds: 1, attempts: 1, inputTokens: 1, outputTokens: 1 };
};

beforeEach(async () => {
  sql = new SQL(process.env.TEST_DATABASE_URL ?? "sqlite://:memory:");
  await sql.file("migrations/0001_case_events.sql");
  store = new CaseStore(sql);
  await sql`delete from case_events`;
  prompts = [];
  answers = {};
  tools = { store, programs, investigator: { ask, vendor: "openai", mostTests: 3 } };
});

afterEach(() => sql.close());

describe("a case", () => {
  it("closes at once, with no agent, when the bill is right", async () => {
    await openCase(tools, ref, bill({}));
    expect((await advance(tools, ref)).state).toMatchObject({ status: "correct" });
    expect(prompts).toHaveLength(0);
  });

  it("runs to a closed credit and waits for the person and the utility on the way", async () => {
    answers = { "letter.write": [goodLetter("$100.00")] };
    await openCase(tools, ref, bill({ billed: "190" })); // Exactly what "large" charges for 40 kW.
    expect((await advance(tools, ref)).state).toMatchObject({
      status: "awaiting-approval",
      audit: { expected: "90", difference: "100" },
      causes: [{ kind: "wrong-schedule", used: "large" }],
    });
    expect((await decide(store, ref, "Dana", true)).state).toMatchObject({ status: "awaiting-credit" });
    expect((await recordCredit(store, ref, "30", "2027-01")).state).toMatchObject({
      status: "awaiting-credit",
      credited: "30",
    });
    expect((await recordCredit(store, ref, "70", "2027-02")).state).toMatchObject({
      status: "closed",
      credited: "100",
    });
  });

  it("keeps every explanation that fits, so a person can see the doubt", async () => {
    answers = { "letter.write": [goodLetter("$160.00")] };
    await openCase(tools, ref, bill({ usage: { kw: "80" }, billed: "330" }));
    expect((await advance(tools, ref)).state).toMatchObject({
      causes: [
        { kind: "wrong-schedule", used: "large" },
        { kind: "wrong-input", input: "kw", used: "160" },
      ],
    });
  });

  it("finds a slip of the hand without an agent", async () => {
    answers = { "letter.write": [goodLetter("$18.00"), goodLetter("$10.00")] };
    const swapped = bill({ usage: { kw: "45" }, billed: "118" }); // 54 kW instead of 45.
    await openCase(tools, ref, swapped);
    expect((await advance(tools, ref)).state).toMatchObject({
      causes: [{ kind: "wrong-input", used: "54", metered: "45", why: "Two digits of the reading are swapped" }],
    });
    const twice = { ...ref, caseId: "case-2" };
    await openCase(tools, twice, bill({ usage: { kw: "44" }, billed: "108" }));
    expect((await advance(tools, twice)).state).toMatchObject({
      causes: [
        { kind: "wrong-input", used: "49" },
        { kind: "wrong-formula", step: "service", used: "2 * (10)", why: "The charge was added twice" },
      ],
    });
  });

  it("accepts an agent's explanation only with printed numbers that give the billed amount", async () => {
    answers = {
      "bill.investigate": [
        { step: "demand", formula: "110 / 44 * kw" },
        { step: "service", formula: "2.5" },
        { step: "demand", formula: "kw * 2.5" },
      ],
      "letter.write": [goodLetter("$22.00")],
    };
    await openCase(tools, ref, bill({ usage: { kw: "44" }, billed: "120" }));
    expect((await advance(tools, ref)).state).toMatchObject({
      causes: [{ kind: "wrong-formula", used: "kw * 2.5", proven: "kw * 2" }],
    });
    expect(prompts[1]).toContain("RESULT: Refused. The quotes do not contain 110.");
    expect(prompts[2]).toContain("RESULT: It gives $90.50, and the bill says $120.00.");
  });

  it("writes no letter without a cause, and says whether an agent finished looking", async () => {
    const wrong = { step: "demand", formula: "kw * 2.5" };
    answers = { "bill.investigate": [wrong, wrong, wrong, new ModelError("down", "openai", false)] };
    await openCase(tools, ref, bill({ billed: "111.11" }));
    expect((await advance(tools, ref)).state).toMatchObject({ status: "unexplained", agent: "searched" });
    const outage = { ...ref, caseId: "case-2" };
    await openCase(tools, outage, bill({ billed: "111.11" }));
    expect((await advance(tools, outage)).state).toMatchObject({ status: "unexplained", agent: "unavailable" });
  });

  it("does not claim on an estimated reading or judge a schedule that is not proven", async () => {
    await openCase(tools, ref, bill({ billed: "190", estimated: true }));
    expect((await advance(tools, ref)).state).toMatchObject({ status: "wait-for-reading" });
    const unproven = { ...ref, caseId: "case-2" };
    await openCase(tools, unproven, bill({ schedule: "unproven" }));
    expect((await advance(tools, unproven)).state).toMatchObject({ status: "opened" });
  });
});

describe("letters", () => {
  it("rejects an invented number, then falls back to a letter written by code", async () => {
    answers = { "letter.write": [goodLetter("$100.00 plus $500.00 for our time"), goodLetter("$10.00")] };
    await openCase(tools, ref, bill({ billed: "190" }));
    const { state } = await advance(tools, ref);
    if (state.status !== "awaiting-approval") throw new Error(state.status);
    expect(prompts[1]).toContain("The number 500.00 is not in the facts");
    expect(state.letter).toContain("a difference of $100.00");
    expect(state.letter).not.toContain("500");
  });
  it("keeps the account number away from every model and puts it in the finished letter", async () => {
    answers = { "letter.write": [goodLetter("$100.00")] };
    await openCase(tools, ref, bill({ billed: "190" }));
    const { state } = await advance(tools, ref);
    expect(prompts.join()).not.toContain(ACCOUNT);
    expect(state).toMatchObject({ letter: expect.stringContaining(ACCOUNT) });
  });
});

describe("crashes and conflicts", () => {
  it("continues after a crash at any step without repeating a finished one", async () => {
    for (const crashAt of [2, 3, 4]) {
      const at = { ...ref, caseId: `crash-${crashAt}` };
      answers = { "letter.write": [goodLetter("$100.00"), goodLetter("$100.00")] };
      let writes = 0;
      const append = store.append.bind(store);
      const failing = Object.assign(Object.create(store), {
        append: async (...args: Parameters<typeof append>) => {
          if (++writes === crashAt - 1) throw new Error("power cut");
          return append(...args);
        },
      }) as CaseStore;
      await openCase(tools, at, bill({ billed: "190" }));
      await expect(advance({ ...tools, store: failing }, at)).rejects.toThrow("power cut");
      expect((await advance(tools, at)).state).toMatchObject({ status: "awaiting-approval" });
      const { history } = (await store.read(at.tenant, at.caseId)) ?? { history: [] };
      expect(history.map(({ event }) => event.type)).toEqual(["opened", "audited", "explained", "drafted"]);
    }
  });
  it("records each step once when two workers run the same case", async () => {
    answers = { "letter.write": [goodLetter("$100.00"), goodLetter("$100.00")] };
    await openCase(tools, ref, bill({ billed: "190" }));
    await Promise.all([advance(tools, ref), advance(tools, ref)]);
    expect((await store.read(ref.tenant, ref.caseId))?.history).toHaveLength(4);
  });
  it("refuses an approval before there is a letter, and a second decision after one", async () => {
    answers = { "letter.write": [goodLetter("$100.00")] };
    await openCase(tools, ref, bill({ billed: "190" }));
    await expect(decide(store, ref, "Dana", true)).rejects.toThrow(/cannot take "decided"/);
    await advance(tools, ref);
    await decide(store, ref, "Dana", false, { note: "Wrong account" });
    await expect(decide(store, ref, "Dana", true)).rejects.toThrow(/"rejected" cannot take "decided"/);
  });
  it("never shows one tenant another tenant's case", async () => {
    await openCase(tools, ref, bill({}));
    expect(await store.read("someone-else", ref.caseId)).toBeNull();
    expect(await store.list("someone-else")).toEqual([]);
    expect((await store.list(ref.tenant)).map(({ id }) => id)).toEqual([ref.caseId]);
  });
});
