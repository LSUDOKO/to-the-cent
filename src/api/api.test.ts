import { beforeEach, describe, expect, it } from "bun:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { SQL } from "bun";
import { z } from "zod";
import { CaseStore } from "@/cases/store";
import { replayAsk } from "@/models/replay";
import { loadKingsportSchedules } from "@/sources/kingsport";
import { exampleOf, readBillForm, WRONG_COLUMN } from "@/web/bill-form";
import { type CaseView, handle, type Services } from "./handle";
import { openPublished } from "./published";
import published from "./published.json";
import { verifiedEmail } from "./sign-in";

const SITE = "https://example.test";
const { programs, readRecording } = openPublished(published);
const schedules = (await loadKingsportSchedules()).filter(({ id }) => programs.has(id));
const known = [...new Set([...programs.values()].flatMap(({ needs }) => needs))];

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicKey = keys.publicKey.export({ type: "spki", format: "pem" }).toString();
const encode = (part: unknown) => Buffer.from(JSON.stringify(part)).toString("base64url");

/** A sign-in token as Clerk makes it, but signed with a key made for this test. */
function signIn({ site = SITE, age = 0, verified = true } = {}): string {
  const now = Math.floor(Date.now() / 1000) - age;
  const claims = { iss: "https://clerk.test", sub: "user_1", azp: site, iat: now, nbf: now, exp: now + 60 };
  const signed = `${encode({ alg: "RS256", typ: "JWT", kid: "test", cat: "cl_B7d4PD111AAA" })}.${encode({ ...claims, email: "dana@school.test", email_verified: verified })}`;
  return `${signed}.${sign("sha256", Buffer.from(signed), keys.privateKey).toString("base64url")}`;
}

let services: Services;
beforeEach(async () => {
  const sql = new SQL("sqlite://:memory:");
  await sql.file("migrations/0001_case_events.sql");
  services = {
    programs,
    writer: { ask: replayAsk(readRecording), vendor: "anthropic" },
    store: new CaseStore(sql),
    allow: async () => true,
    verifiedEmail: (token, site) => verifiedEmail(token, site, publicKey),
  };
});

const exampleBill = (id: string) => {
  const schedule = schedules.find((candidate) => candidate.id === id);
  const program = programs.get(id);
  if (!schedule || !program) throw new Error(`No example for ${id}`);
  const { usage, billed } = readBillForm({}, exampleOf(schedule), program.needs, known);
  return { schedule: id, usage, billed, estimated: false };
};

/** A browser: it keeps its cookie and names its own site when it posts. */
function browser(origin = SITE) {
  let cookie = "";
  const send = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await handle(
      new Request(`${SITE}/api/${path}`, {
        method,
        headers: {
          cookie,
          ...(method === "POST" ? { origin } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      services,
    );
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status: response.status, body: await response.json() };
  };
  const post = (path: string, body: unknown, token?: string) => send("POST", path, body, token);
  /** Opens a case and asks for steps until it waits for a person, as the page does. */
  const open = async (bill: unknown) => {
    let { status, body } = await post("cases", bill);
    while (["differs", "explained"].includes(body.state?.status))
      ({ status, body } = await post(`cases/${body.id}/step`, {}));
    return { status, body };
  };
  return { get: (path: string) => send("GET", path), post, open };
}

describe("published proofs", () => {
  it("refuses a program that no longer gives the utility's answers", () => {
    const damaged = structuredClone(published);
    const charge = damaged.schedules[0]?.program.reading.charges[0];
    if (charge) charge.formula = `${charge.formula} + 0.02`;
    expect(() => openPublished(damaged)).toThrow("so it is not proven");
  });

  it("carries the letter an agent wrote for every example bill on the site", async () => {
    const cases = await Promise.all(schedules.map(({ id }) => browser().open(exampleBill(id))));
    const authors = cases.map(({ body }) =>
      body.history.flatMap(({ event }: CaseView["history"][number]) => (event.type === "drafted" ? event.author : [])),
    );
    expect(authors).toEqual(Array(8).fill(["agent"]));
  });

  it("carries the letter for a price from the wrong column", async () => {
    const { body } = await browser().open({
      schedule: WRONG_COLUMN.schedule,
      usage: { kw: WRONG_COLUMN.kw, kwh: WRONG_COLUMN.kwh },
      billed: WRONG_COLUMN.billed,
      estimated: false,
    });
    expect(body.state).toMatchObject({
      status: "awaiting-approval",
      causes: [{ step: "service_charge", used: "216.28", proven: "69.28" }],
    });
    expect(body.history.at(-1).event).toMatchObject({ type: "drafted", author: "agent" });
  });
});

describe("a case over the API", () => {
  it("goes from a wrong bill to a closed credit", async () => {
    const visitor = browser();
    const opened = await visitor.open(exampleBill("mgs-secondary"));
    expect(opened.body.state).toMatchObject({ status: "awaiting-approval", audit: { difference: "988.25" } });
    const { id } = opened.body;
    const approved = await visitor.post(`cases/${id}/decision`, { by: "Dana Reyes", approve: true });
    expect(approved.body.state.status).toBe("awaiting-credit");
    const part = await visitor.post(`cases/${id}/credit`, { amount: "900", month: "2026-12" });
    expect(part.body.state).toMatchObject({ status: "awaiting-credit", credited: "900" });
    const closed = await visitor.post(`cases/${id}/credit`, { amount: "88.25", month: "2027-01" });
    expect(closed.body.state.status).toBe("closed");
    const list = await visitor.get("cases");
    expect(list.body.map((found: CaseView) => [found.id, found.state.status])).toEqual([[id, "closed"]]);
  });

  it("is invisible to everybody else", async () => {
    const { body } = await browser().post("cases", exampleBill("sgs"));
    const stranger = browser();
    await stranger.post("cases", exampleBill("church"));
    expect((await stranger.get(`cases/${body.id}`)).status).toBe(404);
    const approval = await stranger.post(`cases/${body.id}/decision`, { by: "Stranger", approve: true });
    expect(approval.status).toBe(404);
  });

  it("refuses requests from another site, damaged input and repeated steps", async () => {
    const visitor = browser();
    expect((await browser("https://elsewhere.test").post("cases", exampleBill("sgs"))).status).toBe(403);
    expect((await visitor.post("cases", { ...exampleBill("sgs"), billed: "lots" })).status).toBe(400);
    expect((await visitor.post("cases", { ...exampleBill("sgs"), schedule: "ehg" })).status).toBe(400);
    expect((await visitor.post("cases", { ...exampleBill("sgs"), usage: {} })).status).toBe(400);
    const { body } = await visitor.open(exampleBill("sgs"));
    const decision = { by: "Dana Reyes", approve: true };
    await visitor.post(`cases/${body.id}/decision`, decision);
    expect((await visitor.post(`cases/${body.id}/decision`, decision)).status).toBe(409);
  });

  it("asks a busy caller to wait", async () => {
    services.allow = async () => false;
    expect((await browser().get("cases")).status).toBe(429);
  });
});

it("does not blame the visitor when a stored case cannot be read", async () => {
  const visitor = browser();
  const { id } = (await visitor.open(exampleBill("sgs"))).body;
  const damaged = Object.assign(Object.create(services.store), {
    read: async () => z.object({ type: z.literal("opened") }).parse({ type: "from an older version" }),
  });
  services = { ...services, store: damaged };
  await expect(visitor.get(`cases/${id}`)).rejects.toThrow(z.ZodError); // The Worker reports it and answers 500.
});

describe("signing in", () => {
  const approve = { by: "Dana", approve: true };

  it("puts the verified email on an approval, and works without one", async () => {
    const visitor = browser();
    const first = (await visitor.open(exampleBill("sgs"))).body;
    const signed = await visitor.post(`cases/${first.id}/decision`, approve, signIn());
    expect(signed.body.state.decision).toMatchObject({ by: "Dana", email: "dana@school.test" });
    const second = (await visitor.open(exampleBill("sgs"))).body;
    const typed = await visitor.post(`cases/${second.id}/decision`, approve);
    expect(typed.body.state.decision.email).toBeUndefined();
  });

  it("refuses a proof that is forged, old, unverified or made for another site, and records nothing", async () => {
    const visitor = browser();
    const { id } = (await visitor.open(exampleBill("sgs"))).body;
    const [head, , signature] = signIn().split(".");
    const forged = `${head}.${encode({ email: "boss@school.test", email_verified: true })}.${signature}`;
    for (const token of [
      forged,
      signIn({ age: 3600 }),
      signIn({ verified: false }),
      signIn({ site: "https://x.test" }),
    ])
      expect((await visitor.post(`cases/${id}/decision`, approve, token)).status).toBe(401);
    expect((await visitor.get(`cases/${id}`)).body.state.status).toBe("awaiting-approval");
  });
});
