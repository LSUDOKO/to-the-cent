import { z } from "zod";
import { Bill } from "@/cases/case";
import { decide, type FlowTools, NoSuchCase, openCase, recordCredit, takeStep } from "@/cases/flow";
import { InvalidTransition } from "@/cases/state";
import type { StoredCase } from "@/cases/store";
import { USAGE_NAMES } from "@/tariff/program";

export interface Services extends FlowTools {
  /** False when this caller has asked too often. */
  allow(caller: string): Promise<boolean>;
  /** The email a sign-in token proves for this site. Throws when it proves nothing. */
  verifiedEmail(token: string, site: string): Promise<string>;
}
export interface CaseView extends StoredCase {
  id: string;
}

const Dollars = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount in dollars, such as 988.25");
const NewCase = Bill.pick({ schedule: true, usage: true, estimated: true }).extend({ billed: Dollars });
const Decision = z.object({
  by: z.string().trim().min(1, "Enter your name").max(80),
  approve: z.boolean(),
  note: z.string().trim().max(500).default(""),
});
const Credit = z.object({
  amount: Dollars,
  month: z.string().regex(/^\d{4}-\d{2}$/, "Enter a month, such as 2027-01"),
});

const VISITOR = "ttc_visitor";
const LARGEST_BODY = 10_000;

class Refused extends Error {
  override name = "Refused";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

/** Each visitor is a tenant of their own, so nobody needs an account and nobody sees another's cases. */
function visitorOf(request: Request): string | null {
  const cookie = request.headers.get("cookie")?.match(/(?:^|;\s*)ttc_visitor=([^;]+)/)?.[1];
  return z.uuid().safeParse(cookie).data ?? null;
}

const remember = (visitor: string): Record<string, string> => ({
  "set-cookie": `${VISITOR}=${visitor}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`,
});

async function bodyOf<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  // A browser always names the page that sends a POST, so another site cannot act for a visitor.
  if (request.headers.get("origin") !== new URL(request.url).origin) throw new Refused(403, "Wrong origin");
  const text = await request.text();
  if (text.length > LARGEST_BODY) throw new Refused(413, "Too much text");
  try {
    return schema.parse(JSON.parse(text));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Refused(400, "The request is not JSON");
    throw error;
  }
}

/** Signing in is optional. But a sign-in that does not check out is refused, never dropped in silence. */
async function emailOf(request: Request, { verifiedEmail }: Services): Promise<string | undefined> {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (token === undefined) return undefined;
  try {
    return await verifiedEmail(token, new URL(request.url).origin);
  } catch {
    throw new Refused(401, "Your sign-in could not be checked. Sign in again, or sign out and approve without it.");
  }
}

async function route(request: Request, services: Services): Promise<Response> {
  const { pathname } = new URL(request.url);
  const [, area, caseId, action, ...rest] = pathname.split("/").filter(Boolean);
  const visitor = visitorOf(request);
  const method = `${request.method} ${action ?? ""}`.trim();
  const view = (id: string, found: StoredCase, headers = {}): Response =>
    reply({ id, ...found } satisfies CaseView, 200, headers);

  if (area === "health" && caseId === undefined && method === "GET") {
    await services.store.list("health");
    return reply({ ok: true, provenSchedules: services.programs.size });
  }
  if (area !== "cases" || rest.length > 0) throw new Refused(404, "Not found");

  if (caseId === undefined) {
    if (method === "GET") {
      const cases = visitor ? await services.store.list(visitor) : [];
      return reply(cases.map(({ id, found }): CaseView => ({ id, ...found })));
    }
    if (method !== "POST") throw new Refused(405, "Method not allowed");
    const bill = await bodyOf(request, NewCase);
    const program = services.programs.get(bill.schedule);
    if (!program) throw new Refused(400, "No price book is proven for this schedule");
    // Checked before the case exists. A case that lacks a reading could never move on.
    const missing = program.needs.find((name) => bill.usage[name] === undefined);
    if (missing) throw new Refused(400, `This schedule needs ${USAGE_NAMES[missing]}`);
    const ref = { tenant: visitor ?? crypto.randomUUID(), caseId: crypto.randomUUID() };
    const opened = await openCase(services, ref, { ...bill, account: "EXAMPLE-0001", month: "2026-11" });
    return view(ref.caseId, await takeStep(services, ref, opened), remember(ref.tenant));
  }

  if (!visitor || !z.uuid().safeParse(caseId).success) throw new NoSuchCase();
  const ref = { tenant: visitor, caseId };
  switch (method) {
    case "GET": {
      const found = await services.store.read(ref.tenant, ref.caseId);
      if (!found) throw new NoSuchCase();
      return view(caseId, found);
    }
    // One step at a time, so a visitor sees each idea tested, and a request that is cut off loses only one step.
    case "POST step":
      await bodyOf(request, z.object({}));
      return view(caseId, await takeStep(services, ref));
    case "POST decision": {
      const { by, approve, note } = await bodyOf(request, Decision);
      const email = await emailOf(request, services);
      return view(caseId, await decide(services.store, ref, by, approve, { note, email }));
    }
    case "POST credit": {
      const { amount, month } = await bodyOf(request, Credit);
      return view(caseId, await recordCredit(services.store, ref, amount, month));
    }
    default:
      throw new Refused(405, "Method not allowed");
  }
}

/** The whole API. It takes its services as arguments, so tests run it without a server. */
export async function handle(request: Request, services: Services): Promise<Response> {
  try {
    if (!(await services.allow(request.headers.get("cf-connecting-ip") ?? "local")))
      return reply({ error: "Too many requests. Wait a minute and try again." }, 429, { "retry-after": "60" });
    return await route(request, services);
  } catch (error) {
    if (error instanceof Refused) return reply({ error: error.message }, error.status);
    if (error instanceof NoSuchCase) return reply({ error: "There is no such case" }, 404);
    if (error instanceof InvalidTransition)
      return reply({ error: "This case has already moved on. Reload to see where it stands." }, 409);
    if (error instanceof z.ZodError) return reply({ error: error.issues[0]?.message ?? "Invalid request" }, 400);
    throw error;
  }
}
