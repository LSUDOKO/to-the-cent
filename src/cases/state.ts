import { D, matchesToTheCent } from "@/tariff/money";
import type { CaseEvent, CaseState } from "./case";

export class InvalidTransition extends Error {
  override name = "InvalidTransition";
  constructor(status: CaseState["status"] | "new", event: CaseEvent["type"]) {
    super(`A case that is "${status}" cannot take "${event}"`);
  }
}

/** The only place that knows which event may follow which state. Everything else asks it. */
export function apply(state: CaseState | null, event: CaseEvent): CaseState {
  if (state === null) {
    if (event.type !== "opened") throw new InvalidTransition("new", event.type);
    return { status: "opened", bill: event.bill };
  }
  switch (state.status) {
    case "opened": {
      if (event.type !== "audited") break;
      const facts = { bill: state.bill, audit: event };
      if (matchesToTheCent(new D(event.difference), new D(0))) return { status: "correct", ...facts };
      return { status: state.bill.estimated ? "wait-for-reading" : "differs", ...facts };
    }
    case "differs":
      if (event.type !== "explained") break;
      if (event.causes.length === 0) return { ...state, status: "unexplained", agent: event.agent };
      return { ...state, status: "explained", causes: event.causes };
    case "explained":
      if (event.type !== "drafted") break;
      return { ...state, status: "awaiting-approval", letter: event.letter };
    case "awaiting-approval":
      if (event.type !== "decided") break;
      if (!event.approve) return { ...state, status: "rejected", decision: event };
      return { ...state, status: "awaiting-credit", decision: event, credited: "0" };
    case "awaiting-credit": {
      if (event.type !== "credited") break;
      const credited = new D(state.credited).plus(event.amount);
      const settled = credited.gte(state.audit.difference);
      return { ...state, status: settled ? "closed" : "awaiting-credit", credited: credited.toString() };
    }
    case "correct":
    case "wait-for-reading":
    case "unexplained":
    case "rejected":
    case "closed":
      break;
    default: {
      const unknown: never = state;
      return unknown;
    }
  }
  throw new InvalidTransition(state.status, event.type);
}

export const replay = (events: readonly CaseEvent[]): CaseState | null =>
  events.reduce<CaseState | null>((state, event) => apply(state, event), null);
