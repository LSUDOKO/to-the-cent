import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CaseEvent, CaseState } from "@/cases/case";
import { describeCause, NAME_TOKEN } from "@/cases/letter";
import type { StoredEvent } from "@/cases/store";
import { D, dollars } from "@/tariff/money";
import { caseStore, visitor } from "@/web/cases";
import { loadTitles } from "@/web/shelf";
import { STATUS } from "@/web/status";
import { Amounts } from "../../_parts/amounts";
import { creditCase, decideCase } from "../actions";

export const metadata: Metadata = { title: "Case" };

function describeEvent(event: CaseEvent): string {
  switch (event.type) {
    case "opened":
      return "The case was opened";
    case "audited":
      return `The bill was compared with the proven price book. It should be ${dollars(new D(event.expected))}`;
    case "explained":
      return event.causes.length === 0
        ? event.agent === "searched"
          ? "Neither the common mistakes nor an agent's search gave the billed amount"
          : "None of the common mistakes gives the billed amount"
        : `${event.causes.length} ${event.causes.length === 1 ? "mistake gives" : "mistakes give"} exactly the billed amount`;
    case "drafted":
      return event.author === "agent"
        ? "An agent wrote the letter, and code checked every number in it"
        : "Code wrote the letter from the facts";
    case "decided":
      return `${event.by} ${event.approve ? "approved" : "rejected"} the letter${event.note ? `: ${event.note}` : ""}`;
    case "credited":
      return `${dollars(new D(event.amount))} was credited on the ${event.onBill} bill`;
    default: {
      const unknown: never = event;
      return unknown;
    }
  }
}

function History({ history }: { history: StoredEvent[] }) {
  return (
    <ol className="steps">
      {history.map(({ seq, at, event }) => (
        <li key={seq} className="done">
          {describeEvent(event)}
          <span className="quiet">
            <br />
            <time dateTime={at}>{at.slice(0, 16).replace("T", " ")} UTC</time>
          </span>
        </li>
      ))}
    </ol>
  );
}

function Approval({ id }: { id: string }) {
  return (
    <form action={decideCase} className="fields">
      <input type="hidden" name="case" value={id} />
      <label>
        Your name
        <input name="by" required maxLength={80} autoComplete="name" />
      </label>
      <label>
        Note <span className="quiet">Optional</span>
        <input name="note" maxLength={500} />
      </label>
      <div className="row">
        <button type="submit" name="decision" value="approve">
          Approve letter
        </button>
        <button type="submit" name="decision" value="reject" className="plain">
          Reject letter
        </button>
      </div>
      <p className="quiet">After approval you send the letter yourself. This site never sends anything.</p>
    </form>
  );
}

function Credit({ id, left }: { id: string; left: string }) {
  return (
    <form action={creditCase} className="fields">
      <input type="hidden" name="case" value={id} />
      <p>{left} is still to come. Record each credit when it appears on a bill.</p>
      <label>
        Amount credited
        <input name="amount" required inputMode="decimal" pattern="\d+(\.\d{1,2})?" />
      </label>
      <label>
        On the bill for
        <input name="month" required type="month" defaultValue="2027-01" />
      </label>
      <div>
        <button type="submit">Record credit</button>
      </div>
    </form>
  );
}

const waitingFor = (state: CaseState, id: string) => {
  if (state.status === "awaiting-approval") return <Approval id={id} />;
  if (state.status !== "awaiting-credit") return null;
  return <Credit id={id} left={dollars(new D(state.audit.difference).minus(state.credited))} />;
};

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await visitor();
  const found = tenant ? await (await caseStore()).read(tenant, id) : null;
  if (!found) notFound();
  const { state, history } = found;
  const titles = await loadTitles();
  return (
    <div className="gap-large">
      <header className="stack">
        <h1>{STATUS[state.status].title}</h1>
        <p>
          Account {state.bill.account}, {titles.get(state.bill.schedule) ?? state.bill.schedule}, bill for{" "}
          {state.bill.month}
        </p>
      </header>
      <div className="check">
        <div className="stack">
          {waitingFor(state, id)}
          <h2>What happened</h2>
          <History history={history} />
        </div>
        <div className="bill">
          {"audit" in state && (
            <div className="stack">
              <Amounts
                claimed={{ label: "Billed", amount: new D(state.bill.billed) }}
                correct={{ label: "Price book", amount: new D(state.audit.expected) }}
                difference={{ label: "Difference", amount: new D(state.audit.difference) }}
              />
              {"causes" in state && (
                <>
                  <h2>{state.causes.length > 1 ? "What could explain it" : "What explains it"}</h2>
                  <ul>
                    {state.causes.map((cause) => (
                      <li key={JSON.stringify(cause)}>{describeCause(cause)}</li>
                    ))}
                  </ul>
                </>
              )}
              {state.status === "unexplained" && (
                <p>
                  {state.agent === "unavailable" &&
                    "This site replays recorded answers, so no agent looked further at these numbers. "}
                  No letter was written, because a letter must say what went wrong. Ask the utility how it worked out
                  this bill.
                </p>
              )}
            </div>
          )}
          {"letter" in state && (
            <div className="stub stack">
              <h2>Letter</h2>
              <pre className="letter">
                {state.letter.replaceAll(
                  NAME_TOKEN,
                  "decision" in state && state.decision.approve ? state.decision.by : "[your name]",
                )}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
