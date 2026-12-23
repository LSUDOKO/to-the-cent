import Link from "next/link";
import { D, dollars, matchesToTheCent } from "@/tariff/money";
import { price } from "@/tariff/program";
import { type BillForm, type Fields, readBillForm } from "@/web/bill-form";
import { loadShelf } from "@/web/shelf";
import { Amounts } from "./_parts/amounts";
import { BillLines } from "./_parts/bill-lines";
import { ProofStory } from "./_parts/proof-story";
import { openCaseFromForm } from "./cases/actions";

const DEFAULT = "mgs-secondary";

function Reading({ name, label, value, problem }: BillForm["inputs"][number]) {
  return (
    <label>
      {label}
      <input name={name} defaultValue={value} inputMode="decimal" aria-invalid={problem !== null} />
      {problem && <span className="quiet">{problem}</span>}
    </label>
  );
}

export default async function CheckBill({ searchParams }: { searchParams: Promise<Fields> }) {
  const fields = await searchParams;
  const shelf = await loadShelf();
  const proven = shelf.flatMap(({ schedule, outcome }) =>
    outcome.decision.kind === "proven" ? [{ schedule, outcome, program: outcome.decision.program }] : [],
  );
  const chosen =
    proven.find(({ schedule }) => schedule.id === fields.schedule) ??
    proven.find(({ schedule }) => schedule.id === DEFAULT) ??
    proven[0];
  if (!chosen) return <h1>No price book has been proven yet, so no bill can be checked.</h1>;

  const { schedule, outcome, program } = chosen;
  const form = readBillForm(fields, schedule, program.needs, [
    ...new Set(proven.flatMap((entry) => entry.program.needs)),
  ]);
  const bill = form.valid ? price(program, form.usage) : null;
  const billed = new D(form.valid ? form.billed : 0);
  const difference = bill ? billed.minus(bill.total) : new D(0);
  const right = bill !== null && matchesToTheCent(billed, bill.total);

  return (
    <div className="gap-large">
      <header className="stack">
        <h1>
          {!bill
            ? "This bill cannot be checked yet"
            : right
              ? "This bill is right"
              : `This bill is ${dollars(difference.abs())} too ${difference.gt(0) ? "high" : "low"}`}
        </h1>
        <p>
          To The Cent checks electricity bills against the utility’s own price book. Its AI agents may not judge a bill
          until they have reproduced the utility’s own answers to the cent.
        </p>
      </header>

      <section className="check" aria-label="Bill check">
        <form className="fields" action="/" key={schedule.id}>
          <input type="hidden" name="filledFor" value={schedule.id} />
          <label>
            Rate schedule
            <select name="schedule" defaultValue={schedule.id}>
              {proven.map(({ schedule: { id, title } }) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          {form.inputs.map((field) => (
            <Reading key={field.name} {...field} />
          ))}
          {form.others.length > 0 && (
            <details open={form.others.some(({ problem }) => problem !== null)}>
              <summary>Other readings on the bill</summary>
              <div className="fields">
                <p className="quiet">
                  This schedule does not use them. They help to find out whether another schedule was applied by
                  mistake.
                </p>
                {form.others.map((field) => (
                  <Reading key={field.name} {...field} />
                ))}
              </div>
            </details>
          )}
          <label>
            Amount billed
            <span className="quiet">Base charges and riders, before discounts and taxes</span>
            <input
              name="billed"
              defaultValue={form.billed}
              inputMode="decimal"
              aria-invalid={form.billedProblem !== null}
            />
            {form.billedProblem && <span className="quiet">{form.billedProblem}</span>}
          </label>
          <div>
            <button type="submit">Check this bill</button>
          </div>
          <p className="quiet">
            The first bill shown is an example. Its amount comes from the utility’s calculator, set to the wrong rate
            schedule on purpose.
          </p>
        </form>

        {bill && (
          <div className="bill">
            <div className="stack">
              <h2>{schedule.title}</h2>
              <BillLines bill={bill} />
            </div>
            <div className="stub stack">
              <Amounts
                claimed={{ label: "Billed", amount: billed }}
                correct={{ label: "Price book", amount: bill.total }}
                {...(right ? {} : { difference: { label: "Difference", amount: difference } })}
              />
              {!right && difference.gt(0) && (
                <form action={openCaseFromForm} className="row">
                  <input type="hidden" name="schedule" value={schedule.id} />
                  <input type="hidden" name="billed" value={form.billed} />
                  {[...form.inputs, ...form.others].map(({ name, value }) => (
                    <input key={name} type="hidden" name={name} value={value} />
                  ))}
                  <label className="tick">
                    <input type="checkbox" name="estimated" />
                    The utility estimated this meter reading
                  </label>
                  <button type="submit">Find out why</button>
                  <span className="quiet">Opens a case. Nothing is sent to anyone.</span>
                </form>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="stack">
        <h2>Why this answer can be trusted</h2>
        <ProofStory outcome={outcome} schedule={schedule} />
        <p>
          <Link href={`/price-books/${schedule.id}`}>See both readings and every check</Link>
        </p>
      </section>
    </div>
  );
}
