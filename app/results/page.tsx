import type { Metadata } from "next";
import { type ApproachResult, compareApproaches } from "@/bench/approaches";
import type { AuditScore, PricingScore } from "@/bench/benchmark";
import { loadShelf } from "@/web/shelf";

export const metadata: Metadata = { title: "Results" };

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="bill">
      <div className="scroll">
        <table className="lines">
          <thead>
            <tr>
              {head.map((cell, index) => (
                <th key={cell} scope="col" className={index > 0 ? "money" : undefined}>
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, ...cells]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {cells.map((cell, index) => (
                  <td key={head[index + 1]} className="money">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Audit({ results, pick }: { results: ApproachResult[]; pick: (result: ApproachResult) => AuditScore }) {
  return (
    <Table
      head={["Approach", "Wrong bills caught", "With the right amount", "Right bills accused", "No answer"]}
      rows={results.map((result) => {
        const { caught, wrongBills, rightAmount, accused, rightBills, noAnswer } = pick(result);
        return [result.name, `${caught} of ${wrongBills}`, rightAmount, `${accused} of ${rightBills}`, noAnswer];
      })}
    />
  );
}

/** One square for each right bill. A marked square is a bill that was called wrong. */
function Tally({ results }: { results: ApproachResult[] }) {
  return (
    <dl className="bill tally">
      {results.map(({ name, auditProven: { accused, rightBills } }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            {accused} of {rightBills} accused
          </dd>
          <dd className="squares" aria-hidden="true">
            {Array.from({ length: rightBills }, (_, index) => (
              <span key={index} className={index < accused ? "accused" : undefined} />
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const pricing = (results: ApproachResult[], pick: (result: ApproachResult) => PricingScore) =>
  results.map((result) => {
    const { right, wrong, noAnswer } = pick(result);
    return [result.name, right, wrong, noAnswer];
  });

export default async function Results() {
  const entries = await loadShelf();
  const results = compareApproaches(entries);
  const proven = entries.filter(({ outcome }) => outcome.decision.kind === "proven").length;
  const ours = results.at(-1);
  if (!ours) return null;
  return (
    <div className="gap-large">
      <header className="stack">
        <h1>
          {ours.auditProven.accused} of the {ours.auditProven.rightBills} right bills it judged were accused
        </h1>
        <p>
          The same two models were scored twice: alone, using their first answer, and inside To The Cent. When To The
          Cent cannot prove a rate schedule it gives no answer, and those bills are counted below.
        </p>
      </header>
      <section className="stack">
        <h2>The same {ours.auditProven.rightBills} right bills, judged three ways</h2>
        <p>
          Each square is a bill with no mistake on it, from the {proven} rate schedules that To The Cent proved. A
          marked square is a customer sent to argue about nothing.
        </p>
        <Tally results={results} />
      </section>
      <section className="stack">
        <h2>Finding wrong bills</h2>
        <p>Half of these bills are right. The other half carry one mistake each, planted by this project.</p>
        <h3>All {entries.length} rate schedules</h3>
        <Audit results={results} pick={({ audit }) => audit} />
        <h3>Only the {proven} schedules that To The Cent proved</h3>
        <Audit results={results} pick={({ auditProven }) => auditProven} />
        <p>
          Read the two tables together. On the other {entries.length - proven} schedules the utility’s calculator
          disagrees with both readings, so a “right” bill there is right only according to the calculator.
        </p>
      </section>
      <section className="stack">
        <h2>Pricing bills when demand is a whole number</h2>
        <p>The right answers come from the utility’s calculator. No agent saw these bills.</p>
        <Table head={["Approach", "Right", "Wrong", "No answer"]} rows={pricing(results, ({ whole }) => whole)} />
      </section>
      <section className="stack">
        <h2>Pricing bills when demand has a fraction</h2>
        <p>Here the calculator applies rounding rules that the price book does not state.</p>
        <Table
          head={["Approach", "Right", "Wrong", "No answer"]}
          rows={pricing(results, ({ fractional }) => fractional)}
        />
      </section>
    </div>
  );
}
