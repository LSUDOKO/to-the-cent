"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import type { CaseEvent, CaseState } from "@/cases/case";
import { describeCause, NAME_TOKEN } from "@/cases/letter";
import { D, dollars } from "@/tariff/money";
import { ApiProblem, type CaseRecord, type GetToken, postCase, problemText, readCase } from "@/web/api";
import { STATUS } from "@/web/status";
import { Amounts } from "./amounts";

/** What the machine is doing in the states it can leave on its own. */
const WORKING: Partial<Record<CaseState["status"], string>> = {
  differs: "Code tries the common mistakes. If none fits, an agent proposes one idea at a time and code tests it.",
  explained: "Writing the letter and checking every number in it.",
};

/** Loaded only when there is something to approve. If it cannot load, approving still works without it. */
const SignIn = dynamic(() => import("./sign-in"), { ssr: false });

function describeEvent(event: CaseEvent): string {
  switch (event.type) {
    case "opened":
      return "The case was opened";
    case "audited":
      return `The bill was compared with the proven price book. It should be ${dollars(new D(event.expected))}`;
    case "tested":
      return `An agent proposed ${event.step} = ${event.formula}. ${event.result}`;
    case "explained":
      return event.causes.length === 0
        ? event.agent === "searched"
          ? "Neither the common mistakes nor an agent's search gave the billed amount"
          : "None of the common mistakes gives the billed amount"
        : event.agent === "searched"
          ? "An agent proposed a change that gives exactly the billed amount"
          : `${event.causes.length} ${event.causes.length === 1 ? "mistake gives" : "mistakes give"} exactly the billed amount`;
    case "drafted":
      return event.author === "agent"
        ? "An agent wrote the letter, and code checked every number in it"
        : "Code wrote the letter from the facts";
    case "decided":
      return `${event.by} ${event.approve ? "approved" : "rejected"} the letter${event.note ? `: ${event.note}` : ""}. ${
        event.email ? `Signed in as ${event.email}` : "The name was typed, not verified"
      }`;
    case "credited":
      return `${dollars(new D(event.amount))} was credited on the ${event.onBill} bill`;
    default: {
      const unknown: never = event;
      return unknown;
    }
  }
}

function History({ history, state }: CaseRecord) {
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
      {WORKING[state.status] && (
        <li className="working" aria-live="polite">
          {WORKING[state.status]}
        </li>
      )}
    </ol>
  );
}

interface Answer {
  /** Sends the visitor's answer. The case on the page is replaced by what the server recorded. */
  send(step: "decision" | "credit", body: unknown, token?: GetToken | null): Promise<void>;
  busy: boolean;
}

function Approval({ send, busy }: Answer) {
  const token = useRef<GetToken | null>(null);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const { submitter } = event.nativeEvent;
    const form = new FormData(event.currentTarget, submitter);
    const approve = form.get("decision") === "approve";
    void send("decision", { by: form.get("by"), note: form.get("note"), approve }, token.current);
  };
  return (
    <form onSubmit={submit} className="fields">
      <label>
        Your name
        <input name="by" required maxLength={80} autoComplete="name" />
      </label>
      <label>
        Note <span className="quiet">Optional</span>
        <input name="note" maxLength={500} />
      </label>
      <SignIn token={token} />
      <div className="row">
        <button type="submit" name="decision" value="approve" disabled={busy}>
          Approve letter
        </button>
        <button type="submit" name="decision" value="reject" className="plain" disabled={busy}>
          Reject letter
        </button>
      </div>
      <p className="quiet">After approval you send the letter yourself. This site never sends anything.</p>
    </form>
  );
}

function Credit({ left, send, busy }: Answer & { left: string }) {
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void send("credit", { amount: form.get("amount"), month: form.get("month") });
  };
  return (
    <form onSubmit={submit} className="fields">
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
        <button type="submit" disabled={busy}>
          Record credit
        </button>
      </div>
    </form>
  );
}

const waitingFor = (state: CaseState, answer: Answer) => {
  if (state.status === "awaiting-approval") return <Approval {...answer} />;
  if (state.status !== "awaiting-credit") return null;
  const left = dollars(new D(state.audit.difference).minus(state.credited));
  return <Credit key={left} left={left} {...answer} />;
};

function Missing() {
  return (
    <div className="stack">
      <h1>There is no such case</h1>
      <p>Cases belong to the browser that opened them. This one may have been opened somewhere else.</p>
      <p>
        <Link className="button" href="/cases">
          See your cases
        </Link>
      </p>
    </div>
  );
}

export function CasePage({ titles }: { titles: Readonly<Record<string, string>> }) {
  const [found, setFound] = useState<CaseRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; missing: boolean } | null>(null);
  const failed = (error: unknown) =>
    setProblem({ text: problemText(error), missing: error instanceof ApiProblem && error.status === 404 });

  useEffect(() => {
    readCase(new URLSearchParams(window.location.search).get("id") ?? "none").then(setFound, failed);
  }, []);

  // The server takes one step for each request. The page keeps asking until the case waits for a person.
  useEffect(() => {
    if (!found || !WORKING[found.state.status]) return;
    let left = false;
    postCase(`cases/${found.id}/step`, {}).then((next) => left || setFound(next), failed);
    return () => {
      left = true;
    };
  }, [found]);

  if (!found) {
    if (problem?.missing) return <Missing />;
    return <h1>{problem ? problem.text : "Opening the case…"}</h1>;
  }
  const { id, state } = found;
  const send: Answer["send"] = async (step, body, token) => {
    setBusy(true);
    setProblem(null);
    await postCase(`cases/${id}/${step}`, body, token).then(setFound, failed);
    setBusy(false);
  };
  return (
    <div className="gap-large">
      <header className="stack">
        <h1 aria-live="polite">{STATUS[state.status].title}</h1>
        <p>
          Account {state.bill.account}, {titles[state.bill.schedule] ?? state.bill.schedule}, bill for{" "}
          {state.bill.month}
        </p>
      </header>
      <div className="check">
        <div className="stack">
          {problem && <p role="alert">{problem.text}</p>}
          {waitingFor(state, { send, busy })}
          <h2>What happened</h2>
          <History {...found} />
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
                    "The live agent was not available, so nobody looked further at these numbers. "}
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
