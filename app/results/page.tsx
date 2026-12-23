import type { Metadata } from "next";
import { type ApproachResult, compareApproaches } from "@/bench/approaches";
import type { PricingScore } from "@/bench/benchmark";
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

const pricing = (results: ApproachResult[], pick: (result: ApproachResult) => PricingScore) =>
  results.map((result) => {
    const { right, wrong, noAnswer } = pick(result);
    return [result.name, right, wrong, noAnswer];
  });

export default async function Results() {
  const results = compareApproaches(await loadShelf());
  const ours = results.at(-1);
  if (!ours) return null;
  return (
    <div className="gap-large">
      <header className="stack">
        <h1>
          {ours.audit.accused} right bills accused out of {ours.audit.rightBills}
        </h1>
        <p>
          The same two models were scored twice: alone, using their first answer, and inside To The Cent. When To The
          Cent cannot prove a rate schedule it gives no answer, and those bills are counted below.
        </p>
      </header>
      <section className="stack">
        <h2>Finding wrong bills</h2>
        <p>Half of these bills are right. The other half carry one mistake each, planted by this project.</p>
        <Table
          head={["Approach", "Wrong bills caught", "With the right amount", "Right bills accused", "No answer"]}
          rows={results.map(({ name, audit }) => [
            name,
            `${audit.caught} of ${audit.wrongBills}`,
            audit.rightAmount,
            `${audit.accused} of ${audit.rightBills}`,
            audit.noAnswer,
          ])}
        />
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
