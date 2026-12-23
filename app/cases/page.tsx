import type { Metadata } from "next";
import Link from "next/link";
import { D, dollars } from "@/tariff/money";
import { caseStore, visitor } from "@/web/cases";
import { loadTitles } from "@/web/shelf";
import { STATUS } from "@/web/status";

export const metadata: Metadata = { title: "Your cases" };

export default async function Cases() {
  const tenant = await visitor();
  const [store, titles] = await Promise.all([caseStore(), loadTitles()]);
  const ids = tenant ? await store.list(tenant) : [];
  const cases = await Promise.all(ids.map(async (id) => ({ id, found: tenant ? await store.read(tenant, id) : null })));
  return (
    <div className="stack">
      <h1>Your cases</h1>
      {cases.length === 0 ? (
        <>
          <p>A case follows one wrong bill until the credit arrives. You have none yet.</p>
          <p>
            <Link className="button" href="/">
              Check a bill
            </Link>
          </p>
        </>
      ) : (
        <div className="bill">
          <div className="scroll">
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
                {cases.map(({ id, found }) => {
                  if (!found) return null;
                  const { state } = found;
                  return (
                    <tr key={id}>
                      <th scope="row">
                        <Link href={`/cases/${id}`}>
                          {state.bill.month}, {titles.get(state.bill.schedule) ?? state.bill.schedule}
                        </Link>
                      </th>
                      <td>
                        <span className={STATUS[state.status].open ? "status open" : "status"}>
                          {STATUS[state.status].title}
                        </span>
                      </td>
                      <td className="money">{"audit" in state ? dollars(new D(state.audit.difference)) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
