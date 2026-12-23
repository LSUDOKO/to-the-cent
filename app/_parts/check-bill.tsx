"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, type SubmitEvent, useEffect, useState } from "react";
import { type PublishedProgram, unpack } from "@/proof/prove";
import { D, dollars, matchesToTheCent } from "@/tariff/money";
import { price } from "@/tariff/program";
import { postCase, problemText } from "@/web/api";
import { type BillForm, type ExampleBill, type Fields, readBillForm, WRONG_COLUMN } from "@/web/bill-form";
import { Amounts } from "./amounts";
import { BillLines } from "./bill-lines";

export interface Book {
  title: string;
  example: ExampleBill;
  program: PublishedProgram;
  story: ReactNode;
}

const fieldsOf = (form: HTMLFormElement): Fields =>
  Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, String(value)]));

function Reading({ name, label, value, problem }: BillForm["inputs"][number]) {
  return (
    <label>
      {label}
      <input name={name} defaultValue={value} inputMode="decimal" aria-invalid={problem !== null} />
      {problem && <span className="quiet">{problem}</span>}
    </label>
  );
}

/** Asks the server for a case. The server prices the bill again itself and never trusts this page. */
function OpenCase({ schedule, form }: { schedule: string; form: BillForm }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; problem: string | null }>({ busy: false, problem: null });
  const open = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const estimated = new FormData(event.currentTarget).has("estimated");
    setState({ busy: true, problem: null });
    try {
      const { id } = await postCase("cases", { schedule, usage: form.usage, billed: form.billed, estimated });
      router.push(`/case?id=${id}`);
    } catch (error) {
      setState({ busy: false, problem: problemText(error) });
    }
  };
  return (
    <form onSubmit={open} className="row">
      <label className="tick">
        <input type="checkbox" name="estimated" />
        The utility estimated this meter reading
      </label>
      <button type="submit" disabled={state.busy}>
        {state.busy ? "Looking for the cause…" : "Find out why"}
      </button>
      {state.problem ? (
        <span role="alert">{state.problem}</span>
      ) : (
        <span className="quiet">Opens a case. Nothing is sent to anyone.</span>
      )}
    </form>
  );
}

export function CheckBill({ books, first }: { books: Book[]; first: string }) {
  const [fields, setFields] = useState<Fields>({});
  // The page is a file, so a shared link is read here and not on the server.
  const [formKey, setFormKey] = useState(0);
  useEffect(() => {
    if (window.location.search === "") return;
    setFields(Object.fromEntries(new URLSearchParams(window.location.search)));
    setFormKey((key) => key + 1);
  }, []);

  const pick = (id: string | undefined) => books.find(({ example }) => example.id === id);
  const book = pick(fields.schedule) ?? pick(first) ?? books[0];
  if (!book) return <h1>No price book has been proven yet, so no bill can be checked.</h1>;

  const { title, example } = book;
  const program = unpack(book.program);
  const known = [...new Set(books.flatMap((each) => unpack(each.program).needs))];
  const form = readBillForm(fields, example, program.needs, known);
  const bill = form.valid ? price(program, form.usage) : null;
  const billed = new D(form.valid ? form.billed : 0);
  const difference = bill ? billed.minus(bill.total) : new D(0);
  const right = bill !== null && matchesToTheCent(billed, bill.total);

  const show = (next: Fields) => {
    setFields(next);
    const query = new URLSearchParams(Object.entries(next).flatMap(([name, value]) => (value ? [[name, value]] : [])));
    window.history.replaceState(null, "", `?${query}`);
  };

  /** The inputs keep what was typed, so new values need a new form. */
  const startFrom = (next: Fields) => {
    show(next);
    setFormKey((key) => key + 1);
  };

  return (
    <div className="gap-large">
      <header className="stack">
        <h1 aria-live="polite">
          {!bill
            ? "This bill cannot be checked yet"
            : right
              ? "This bill is right"
              : `This bill is ${dollars(difference.abs())} too ${difference.gt(0) ? "high" : "low"}`}
        </h1>
        <p className="lede">
          To The Cent checks electricity bills against the utility’s own price book. Its AI agents may not judge a bill
          until they have reproduced the utility’s own answers to the cent.
        </p>
      </header>

      <section className="check" aria-label="Bill check">
        <form
          className="panel fields"
          key={`${example.id} ${formKey}`}
          onSubmit={(event) => {
            event.preventDefault();
            show(fieldsOf(event.currentTarget));
          }}
        >
          <input type="hidden" name="filledFor" value={example.id} />
          <label>
            Rate schedule
            <select
              name="schedule"
              defaultValue={example.id}
              onChange={(event) => show({ schedule: event.target.value })}
            >
              {books.map((each) => (
                <option key={each.example.id} value={each.example.id}>
                  {each.title}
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
            <button type="submit" className="glass">
              Check this bill
            </button>
          </div>
          <p className="quiet">
            The first bill shown is an example. Its amount comes from the utility’s calculator, set to the wrong rate
            schedule on purpose.
          </p>
          <p>
            <button type="button" className="link" onClick={() => startFrom(WRONG_COLUMN)}>
              Try a harder one, with a price from the wrong column
            </button>
          </p>
        </form>

        {bill && (
          <div className="bill">
            <div className="stack">
              <h2>{title}</h2>
              <BillLines bill={bill} />
            </div>
            <div className="stub stack">
              <Amounts
                claimed={{ label: "Billed", amount: billed }}
                correct={{ label: "Price book", amount: bill.total }}
                {...(right ? {} : { difference: { label: "Difference", amount: difference } })}
              />
              {!right && difference.gt(0) && <OpenCase schedule={example.id} form={form} />}
            </div>
          </div>
        )}
      </section>

      <section className="beside">
        <h2>Why this answer can be trusted</h2>
        <div className="stack">
          {book.story}
          <p>
            <Link href={`/price-books/${example.id}`}>See both readings and every check</Link>
          </p>
        </div>
      </section>
    </div>
  );
}
