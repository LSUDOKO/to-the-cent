"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { D, dollars } from "@/tariff/money";
import { type CaseRecord, listCases, problemText } from "@/web/api";
import { STATUS } from "@/web/status";

export function CaseList({ titles }: { titles: Readonly<Record<string, string>> }) {
  const [cases, setCases] = useState<CaseRecord[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    listCases().then(setCases, (error: unknown) => setProblem(problemText(error)));
  }, []);

  if (problem) return <p role="alert">{problem}</p>;
  if (!cases) return <p className="quiet">Looking up your cases…</p>;
  if (cases.length === 0)
    return (
      <>
        <p>A case follows one wrong bill until the credit arrives. You have none yet.</p>
        <p>
          <Link className="button glass" href="/">
            Check a bill
          </Link>
        </p>
      </>
    );
  return (
    <div className="panel">
      <div className="rows">
        <table className="lines">
          <thead>
            <tr>
              <th scope="col">Bill</th>
              <th scope="col">Where it stands</th>
              <th scope="col" className="money">
                Difference
              </th>
            </tr>
          </thead>
          <tbody>
            {cases.map(({ id, state }) => (
              <tr key={id}>
                <th scope="row">
                  <Link href={`/case?id=${id}`}>
                    {state.bill.month}, {titles[state.bill.schedule] ?? state.bill.schedule}
                  </Link>
                </th>
                <td>
                  <span className={STATUS[state.status].open ? "status open" : "status"}>
                    {STATUS[state.status].title}
                  </span>
                </td>
                <td className="money" data-label="Difference">
                  {"audit" in state ? dollars(new D(state.audit.difference)) : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
