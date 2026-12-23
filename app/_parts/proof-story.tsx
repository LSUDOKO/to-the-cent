import type { Outcome, Round } from "@/agents/prove-schedule";
import type { Vendor } from "@/models/types";
import type { Schedule } from "@/sources/kingsport";
import { dollars, matchesToTheCent } from "@/tariff/money";
import { type Program, price } from "@/tariff/program";

export const VENDORS: Record<Vendor, string> = { openai: "Codex", anthropic: "Claude", google: "Gemini" };
const MODES = { nearest: "to the nearest whole number", up: "up to a whole number", down: "down to a whole number" };

const score = (program: Program, { heldOut }: Schedule): number =>
  heldOut.filter(({ usage, total }) => matchesToTheCent(price(program, usage).total, total)).length;

function RoundStory({ round }: { round: Round }) {
  const { ruling } = round;
  const arbiter = VENDORS[round.arbiter];
  return (
    <li className="done stack">
      <h3>
        {round.kind === "split"
          ? "The two readings disagreed"
          : "The utility’s calculator disagreed with both readings"}
      </h3>
      {round.kind === "split" ? (
        <p>
          Code found the smallest bill that shows it: {inputs(round.split.usage)}. One reading gives{" "}
          {dollars(round.split.totals[0])} and the other {dollars(round.split.totals[1])}. {arbiter} read the pages
          again for that one bill.
        </p>
      ) : (
        <p>
          {round.count} of {round.outOf} bills did not match. On the simplest one the readings give{" "}
          {dollars(round.found.ours.total)} and the calculator {dollars(round.found.example.total)}. {arbiter} read the
          pages again for that one bill.
        </p>
      )}
      <blockquote>
        Page {ruling.page}: “{ruling.quote}”
      </blockquote>
      <p className="quiet">{ruling.reason}</p>
    </li>
  );
}

const inputs = (usage: Record<string, string>): string =>
  Object.entries(usage)
    .map(([name, value]) => `${name.replaceAll("_", " ")} ${value}`)
    .join(", ");

/** What happened, in order. Each step is something that was checked, not something an agent said. */
export function ProofStory({ outcome, schedule }: { outcome: Outcome; schedule: Schedule }) {
  const { drafts, rounds, decision } = outcome;
  return (
    <ol className="steps">
      <li className="done stack">
        <h3>{drafts.map(({ vendor }) => VENDORS[vendor]).join(" and ")} read the price book separately</h3>
        <p>
          Neither saw the other’s work. Code confirmed that every quote is on the page named, and that every number in a
          formula appears in its quotes.
        </p>
      </li>
      {rounds.map((round, index) => (
        <RoundStory key={index} round={round} />
      ))}
      {decision.kind === "proven" && (
        <>
          <li className="done stack">
            <h3>The reading reproduced all {decision.record.examplesMatched} test bills to the cent</h3>
            <p>The answers come from the utility’s own bill calculator, not from this project.</p>
            {decision.record.unwritten && (
              <p>
                The calculator rounds{" "}
                {decision.record.unwritten.input === "kw" ? "demand" : decision.record.unwritten.input}{" "}
                {MODES[decision.record.unwritten.mode]}. The price book does not say so. Code found the rule from the
                calculator’s answers, and no other rounding rule fits them.
              </p>
            )}
          </li>
          <li className="done stack">
            <h3>
              Then it was tried on {schedule.heldOut.length} bills no agent had seen, and got{" "}
              {score(decision.program, schedule)} right
            </h3>
            <p>
              Before any check, the first drafts got{" "}
              {drafts.map(({ vendor, program }) => `${score(program, schedule)} (${VENDORS[vendor]})`).join(" and ")}.
            </p>
          </li>
        </>
      )}
      {decision.kind === "disputed" && (
        <li className="stack">
          <h3>The calculator disagrees with both readings, so no bill is judged</h3>
          <p>
            An agent proposed what the calculator does instead, and code tested each idea. After{" "}
            {decision.explanation.tests} {decision.explanation.tests === 1 ? "test" : "tests"} the changes below
            reproduced all {decision.outOf} answers. On the {schedule.heldOut.length} unseen bills they predict{" "}
            {score(decision.explanation.imitation, schedule)}. Either the calculator departs from the price book or both
            readers misread it. Only the utility can say.
          </p>
        </li>
      )}
      {decision.kind === "needs-person" && (
        <li className="stack">
          <h3>The proof stopped, so no bill is judged</h3>
          <p>{decision.reason}</p>
        </li>
      )}
    </ol>
  );
}
