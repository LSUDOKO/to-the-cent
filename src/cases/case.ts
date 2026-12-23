import { z } from "zod";
import { USAGE_NAMES } from "@/tariff/program";

const Money = z.string().regex(/^-?\d+(\.\d+)?$/);
const Quantity = z.string().regex(/^\d+(\.\d+)?$/);

/** A bill as the customer received it. */
export const Bill = z.object({
  account: z.string().min(1).max(60),
  schedule: z.string(),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  usage: z.partialRecord(z.enum(Object.keys(USAGE_NAMES) as (keyof typeof USAGE_NAMES)[]), Quantity),
  billed: Money,
  /** The utility guessed the meter reading. A later bill may correct it, so a claim would be premature. */
  estimated: z.boolean(),
});
export type Bill = z.infer<typeof Bill>;

/** Something that, applied to the proven program, gives exactly the amount that was billed. */
export const Cause = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("wrong-schedule"), used: z.string() }),
  z.object({ kind: z.literal("wrong-input"), input: z.string(), used: Quantity, metered: Quantity, why: z.string() }),
  z.object({
    kind: z.literal("wrong-formula"),
    step: z.string(),
    used: z.string(),
    proven: z.string(),
    why: z.string(),
  }),
]);
export type Cause = z.infer<typeof Cause>;

/** Whether an agent looked for a cause. "unavailable" means the search did not finish, so nothing is ruled out. */
const Search = z.enum(["not-needed", "searched", "unavailable"]);

export const CaseEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("opened"), bill: Bill }),
  z.object({ type: z.literal("audited"), expected: Money, difference: Money, proof: z.string() }),
  /** One idea of an agent, and what code said about it. */
  z.object({ type: z.literal("tested"), step: z.string(), formula: z.string(), result: z.string() }),
  z.object({ type: z.literal("explained"), causes: z.array(Cause), agent: Search }),
  z.object({ type: z.literal("drafted"), letter: z.string(), author: z.enum(["agent", "template"]) }),
  z.object({
    type: z.literal("decided"),
    /** The name as it was typed. Nobody checked it. */
    by: z.string().min(1),
    /** Only when the person was signed in: the email that the sign-in service verified. */
    email: z.email().optional(),
    approve: z.boolean(),
    note: z.string().max(500),
  }),
  z.object({ type: z.literal("credited"), amount: Money, onBill: z.string() }),
]);
export type CaseEvent = z.infer<typeof CaseEvent>;
export type Of<T extends CaseEvent["type"]> = Extract<CaseEvent, { type: T }>;

interface Audited {
  bill: Bill;
  audit: Of<"audited">;
}
interface Drafted extends Audited {
  causes: Cause[];
  letter: string;
}
export type CaseState =
  | { status: "opened"; bill: Bill }
  | ({ status: "correct" } & Audited)
  | ({ status: "wait-for-reading" } & Audited)
  | ({ status: "differs"; tests: Of<"tested">[] } & Audited)
  /** The bill is wrong but nothing reproduces it. No letter is written on a guess. */
  | ({ status: "unexplained"; agent: z.infer<typeof Search> } & Audited)
  | ({ status: "explained"; causes: Cause[] } & Audited)
  | ({ status: "awaiting-approval" } & Drafted)
  | ({ status: "rejected"; decision: Of<"decided"> } & Drafted)
  | ({ status: "awaiting-credit"; decision: Of<"decided">; credited: string } & Drafted)
  | ({ status: "closed"; decision: Of<"decided">; credited: string } & Drafted);
