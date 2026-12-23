import type { ApproachResult } from "@/bench/approaches";

/** One square for each right bill. A lit square is a bill that was called wrong. */
export function Tally({ results }: { results: ApproachResult[] }) {
  return (
    <dl className="panel tally">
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
