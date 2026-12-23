import type { CaseState } from "@/cases/case";

/** What each state means to the person who pays the bills. */
export const STATUS: Record<CaseState["status"], { title: string; open: boolean }> = {
  opened: { title: "Waiting for a proven price book", open: true },
  correct: { title: "The bill is right", open: false },
  "wait-for-reading": { title: "Waiting for a real meter reading", open: true },
  differs: { title: "Looking for the cause", open: true },
  unexplained: { title: "Wrong, but the cause is not known", open: true },
  explained: { title: "Writing the letter", open: true },
  "awaiting-approval": { title: "Waiting for your approval", open: true },
  rejected: { title: "You rejected the letter", open: false },
  "awaiting-credit": { title: "Waiting for the credit", open: true },
  closed: { title: "Credited in full", open: false },
};
