import { publish } from "@/proof/prove";
import { exampleOf } from "@/web/bill-form";
import { loadShelf } from "@/web/shelf";
import { type Book, CheckBill } from "./_parts/check-bill";
import { ProofStory } from "./_parts/proof-story";

export default async function Home() {
  const books = (await loadShelf()).flatMap(({ schedule, outcome }): Book[] =>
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
  return <CheckBill books={books} first="mgs-secondary" />;
}
