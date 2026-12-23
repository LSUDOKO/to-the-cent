import Link from "next/link";
import { compareApproaches } from "@/bench/approaches";
import { publish } from "@/proof/prove";
import { exampleOf } from "@/web/bill-form";
import { loadShelf } from "@/web/shelf";
import { type Book, CheckBill } from "./_parts/check-bill";
import { ProofStory } from "./_parts/proof-story";
import { Tally } from "./_parts/tally";

const EARN = [
  {
    image: "read",
    title: "Two agents read the price book apart",
    text: "Codex and Claude never see each other’s work. Code checks every quote against the page it names, and looks for a bill they disagree on.",
  },
  {
    image: "prove",
    title: "The reading must pass the gate",
    text: "It has to reproduce 20 answers from the utility’s own calculator, each to the cent. One miss, and no bill on that schedule is judged.",
  },
  {
    image: "approve",
    title: "A person signs the letter",
    text: "Code finds the mistake that gives exactly the billed amount and checks every number in the letter. Nothing leaves without a name on it.",
  },
];

export default async function Home() {
  const shelf = await loadShelf();
  const books = shelf.flatMap(({ schedule, outcome }): Book[] =>
    outcome.decision.kind === "proven"
      ? [
          {
            title: schedule.title,
            example: exampleOf(schedule),
            program: publish(outcome.decision.program),
            story: <ProofStory outcome={outcome} schedule={schedule} />,
          },
        ]
      : [],
  );
  return (
    <div className="gap-large">
      <CheckBill books={books} first="mgs-secondary" />
      <section className="stack">
        <h2>How an agent earns the right to judge a bill</h2>
        <ol className="earn">
          {EARN.map(({ image, title, text }) => (
            <li key={image}>
              <img src={`/media/${image}.webp`} alt="" width={960} height={640} loading="lazy" />
              <h3>{title}</h3>
              <p className="quiet">{text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="stack">
        <h2>Right bills called wrong</h2>
        <p>
          Each square is a bill with no mistake on it, from the {books.length} rate schedules that To The Cent proved. A
          lit square is a customer sent to argue about nothing.
        </p>
        <Tally results={compareApproaches(shelf)} />
        <p>
          <Link href="/results">See every result, with the bills it would not answer</Link>
        </p>
      </section>
    </div>
  );
}
