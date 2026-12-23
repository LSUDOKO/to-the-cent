import type { Metadata } from "next";
import Link from "next/link";
import type { Decision } from "@/agents/prove-schedule";
import { loadShelf } from "@/web/shelf";

export const metadata: Metadata = { title: "Price books" };

const RESULT: Record<Decision["kind"], string> = {
  proven: "Proven, bills can be checked",
  disputed: "Calculator disagrees with both readings",
  "needs-person": "Needs a person",
};

export default async function PriceBooks() {
  const shelf = await loadShelf();
  const proven = shelf.filter(({ outcome }) => outcome.decision.kind === "proven").length;
  return (
    <div className="stack">
      <h1>
        {proven} of {shelf.length} rate schedules proven
      </h1>
      <p>
        All are from one price book, the Kingsport Power tariff of November 2026. A schedule that is not proven is never
        used to judge a bill.
      </p>
      <div className="panel">
        <div className="rows">
          <table className="lines">
            <thead>
              <tr>
                <th scope="col">Rate schedule</th>
                <th scope="col">Result</th>
                <th scope="col" className="money">
                  Rulings needed
                </th>
              </tr>
            </thead>
            <tbody>
              {shelf.map(({ schedule, outcome }) => (
                <tr key={schedule.id}>
                  <th scope="row">
                    <Link href={`/price-books/${schedule.id}`}>{schedule.title}</Link>
                  </th>
                  <td>
                    <span className={outcome.decision.kind === "proven" ? "status proven" : "status open"}>
                      {RESULT[outcome.decision.kind]}
                    </span>
                  </td>
                  <td className="money" data-label="Rulings needed">
                    {outcome.rounds.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
