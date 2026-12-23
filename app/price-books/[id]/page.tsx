import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { CheckedReading } from "@/readers/read";
import { loadCalculatorCells } from "@/sources/kingsport";
import { loadShelf } from "@/web/shelf";
import { ProofStory, VENDORS } from "../../_parts/proof-story";

type Props = { params: Promise<{ id: string }> };

export const dynamicParams = false;
export const generateStaticParams = async () => (await loadShelf()).map(({ schedule: { id } }) => ({ id }));

const find = async (id: string) => (await loadShelf()).find(({ schedule }) => schedule.id === id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find((await params).id))?.schedule.title ?? "Price book" };
}

function Draft({ draft }: { draft: CheckedReading }) {
  const { reading } = draft;
  return (
    <section className="panel">
      <div className="stack">
        <h3>First draft by {VENDORS[draft.vendor]}</h3>
        <p className="quiet">
          {draft.calls.at(-1)?.model}, pages {draft.pages.join(", ")}
        </p>
        <div className="scroll">
          <table className="lines">
            <thead>
              <tr>
                <th scope="col">Step</th>
                <th scope="col">Formula, and the words behind it</th>
              </tr>
            </thead>
            <tbody>
              {[...reading.quantities, ...reading.charges, ...reading.minimum].map(
                ({ name, label, formula, cites }, index) => (
                  <tr key={`${name}-${index}`}>
                    <th scope="row">{label}</th>
                    <td>
                      <code>{formula}</code>
                      {cites.map(({ page, quote }) => (
                        <span className="quote" key={`${page}-${quote}`}>
                          Page {page}: “{quote}”
                        </span>
                      ))}
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export default async function PriceBook({ params }: Props) {
  const entry = await find((await params).id);
  if (!entry) notFound();
  const { schedule, outcome } = entry;
  const { decision } = outcome;
  const cells = await loadCalculatorCells(schedule.id);
  const seconds = outcome.calls.reduce((sum, { milliseconds }) => sum + milliseconds, 0) / 1000;
  return (
    <div className="gap-large">
      <header className="stack">
        <h1>{schedule.title}</h1>
        <p>
          {outcome.calls.length} recorded agent answers, {Math.round(seconds)} seconds of model time. The checks below
          ran again when this site was built.
        </p>
      </header>
      <ProofStory outcome={outcome} schedule={schedule} />
      {decision.kind === "disputed" && (
        <section className="stack">
          <h2>Where the calculator disagrees with both readings</h2>
          <div className="panel">
            <div className="scroll">
              <table className="lines">
                <thead>
                  <tr>
                    <th scope="col">Step</th>
                    <th scope="col">Both readings</th>
                    <th scope="col">Calculator behaves like</th>
                  </tr>
                </thead>
                <tbody>
                  {decision.explanation.departures.map(({ step, label, reading, calculator }) => (
                    <tr key={step}>
                      <th scope="row">{label}</th>
                      <td>
                        <code>{reading}</code>
                      </td>
                      <td>
                        <code>{calculator}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {cells.length > 0 && (
            <>
              <h3>What the spreadsheet really contains</h3>
              <p>No agent saw these cells. Compare them with the explanation above.</p>
              <div className="panel">
                <div className="scroll">
                  <table className="lines">
                    <thead>
                      <tr>
                        <th scope="col">Cell</th>
                        <th scope="col">Holds</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cells.map(({ cell, holds, meaning }) => (
                        <tr key={cell}>
                          <th scope="row">
                            {cell}
                            <span className="quote">{meaning}</span>
                          </th>
                          <td>
                            <code>{holds}</code>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}
      {decision.kind === "proven" && (
        <p>
          <Link className="button glass" href={`/?schedule=${schedule.id}`}>
            Check a bill on this schedule
          </Link>
        </p>
      )}
      <section className="stack">
        <h2>What each reader wrote before any feedback</h2>
        {outcome.drafts.map((draft) => (
          <Draft key={draft.vendor} draft={draft} />
        ))}
      </section>
    </div>
  );
}
