import { D } from "@/tariff/money";
import { price } from "@/tariff/program";
import type { Bill, CaseEvent, CaseState } from "./case";
import { explain, type Investigator, type ProvenPrograms } from "./explain";
import { writeLetter } from "./letter";
import { InvalidTransition } from "./state";
import type { CaseStore, StoredCase } from "./store";

export interface FlowTools {
  store: CaseStore;
  programs: ProvenPrograms;
  investigator: Investigator;
}
export interface CaseRef {
  tenant: string;
  caseId: string;
}

/** The next step a machine may take, or null when the case waits for a person, the utility, or nothing. */
async function nextStep(state: CaseState, { programs, investigator }: FlowTools): Promise<CaseEvent | null> {
  switch (state.status) {
    case "opened": {
      const program = programs.get(state.bill.schedule);
      if (!program) return null; // No proof, no opinion. The case waits until the schedule is proven.
      const expected = price(program, state.bill.usage).total;
      const difference = new D(state.bill.billed).minus(expected);
      return {
        type: "audited",
        expected: expected.toString(),
        difference: difference.toString(),
        proof: program.schedule,
      };
    }
    case "differs":
      return { type: "explained", causes: await explain(state.bill, programs, investigator) };
    case "explained": {
      const program = programs.get(state.bill.schedule);
      if (!program) return null;
      return {
        type: "drafted",
        ...(await writeLetter({ bill: state.bill, program, causes: state.causes }, investigator)),
      };
    }
    default:
      return null;
  }
}

async function mustRead(store: CaseStore, { tenant, caseId }: CaseRef): Promise<StoredCase> {
  const found = await store.read(tenant, caseId);
  if (!found) throw new Error("No such case");
  return found;
}

/** Opening the same case twice is harmless. The first bill stays. */
export async function openCase({ store }: FlowTools, { tenant, caseId }: CaseRef, bill: Bill): Promise<void> {
  if (await store.read(tenant, caseId)) return;
  await store.append(tenant, caseId, null, { type: "opened", bill });
}

/**
 * Carry a case as far as a machine may. Safe to call again after a crash and safe to call twice at
 * once: finished steps are read from the log, and the log accepts each step only once.
 */
export async function advance(tools: FlowTools, ref: CaseRef): Promise<CaseState> {
  for (;;) {
    const current = await mustRead(tools.store, ref);
    const event = await nextStep(current.state, tools);
    if (!event) return current.state;
    await tools.store.append(ref.tenant, ref.caseId, current, event);
  }
}

async function record(store: CaseStore, ref: CaseRef, event: CaseEvent): Promise<CaseState> {
  const current = await mustRead(store, ref);
  const added = await store.append(ref.tenant, ref.caseId, current, event);
  if (!added) throw new InvalidTransition(current.state.status, event.type);
  return (await mustRead(store, ref)).state;
}

export const decide = (store: CaseStore, ref: CaseRef, by: string, approve: boolean, note = ""): Promise<CaseState> =>
  record(store, ref, { type: "decided", by, approve, note });

export const recordCredit = (store: CaseStore, ref: CaseRef, amount: string, onBill: string): Promise<CaseState> =>
  record(store, ref, { type: "credited", amount, onBill });
