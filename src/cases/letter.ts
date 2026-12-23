import { z } from "zod";
import type { Ask } from "@/models/ask";
import { ModelError, type Vendor } from "@/models/types";
import type { ProvenProgram } from "@/proof/prove";
import { decidingFirst } from "@/tariff/citations";
import { D, dollars } from "@/tariff/money";
import { price, USAGE_NAMES } from "@/tariff/program";
import type { Bill, Cause } from "./case";

/** Models see this instead of the account number. Code puts the real one back. */
export const ACCOUNT_TOKEN = "[ACCOUNT]";
/** Stays in the stored letter. The person who approves the letter signs it. */
export const NAME_TOKEN = "[NAME]";

const SYSTEM = `You write short, polite letters asking an electric utility to correct a bill.
Use only the facts given. Copy every number exactly as it is written in the facts. Do not work out new numbers.
Do not accuse anyone, threaten, or cite laws. Write ${ACCOUNT_TOKEN} where the account number belongs and ${NAME_TOKEN} as the signature.
Answer only with the requested JSON.`;

const Letter = z.object({ letter: z.string().min(100).max(3000) });

export function describeCause(cause: Cause): string {
  switch (cause.kind) {
    case "wrong-schedule":
      return `The billed amount is exactly what the rate schedule "${cause.used}" would charge for this usage.`;
    case "wrong-input":
      return `The billed amount is exactly what ${cause.used} would give in place of the metered ${cause.metered} for ${cause.input}. ${cause.why}.`;
    case "wrong-formula":
      return `The billed amount is exactly what "${cause.used}" would give in place of "${cause.proven}" for the ${cause.step.replaceAll("_", " ")}. ${cause.why}.`;
    default: {
      const unknown: never = cause;
      return unknown;
    }
  }
}

export interface LetterFacts {
  bill: Bill;
  program: ProvenProgram;
  causes: readonly Cause[];
}

/** Everything a letter may say. It is also shown to the person who approves the letter. */
export function factSheet({ bill, program, causes }: LetterFacts): string {
  const correct = price(program, bill.usage);
  return [
    `Account: ${ACCOUNT_TOKEN}`,
    `Bill month: ${bill.month}`,
    `Rate schedule: ${program.schedule}`,
    ...program.needs.map((name) => `Metered ${name}: ${bill.usage[name]} (${USAGE_NAMES[name]})`),
    `Billed before discount and taxes: ${dollars(new D(bill.billed))}`,
    "Correct charges:",
    ...correct.lines.map(({ label, amount, formula, cites }) => {
      const [cite] = decidingFirst(formula, cites);
      return `  ${label}: ${dollars(amount)}${cite ? `, price book page ${cite.page}: "${cite.quote}"` : ""}`;
    }),
    `  Correct total: ${dollars(correct.total)}`,
    `Difference: ${dollars(new D(bill.billed).minus(correct.total))}`,
    ...causes.map((cause) => `Finding: ${describeCause(cause)}`),
  ].join("\n");
}

const numbersIn = (text: string): string[] => text.match(/\d[\d,]*(?:\.\d+)?/g)?.map((n) => n.replace(/,+$/, "")) ?? [];

/** A letter may contain only numbers from the fact sheet, and must state the amount it asks for. */
export function letterProblems(letter: string, facts: string, difference: string): string[] {
  const allowed = new Set(numbersIn(facts));
  const invented = [...new Set(numbersIn(letter))].filter((number) => !allowed.has(number));
  return [
    ...invented.map((number) => `The number ${number} is not in the facts`),
    ...(letter.includes(difference) ? [] : [`The letter must state the difference, ${difference}`]),
    ...(letter.includes(NAME_TOKEN) ? [] : [`The letter must be signed ${NAME_TOKEN}`]),
    ...(letter.includes(ACCOUNT_TOKEN) ? [] : [`The letter must contain ${ACCOUNT_TOKEN}`]),
  ];
}

function template(facts: string, difference: string): string {
  return `Re: account ${ACCOUNT_TOKEN}

We checked this bill against your published price book and found a difference of ${difference}. The working is below. Please review it, correct the bill, and credit the difference to the account.

${facts}

Thank you.
${NAME_TOKEN}`;
}

export interface Writer {
  ask: Ask;
  vendor: Vendor;
}

export async function writeLetter(
  facts: LetterFacts,
  { ask, vendor }: Writer,
): Promise<{ letter: string; author: "agent" | "template" }> {
  const sheet = factSheet(facts);
  const difference = dollars(new D(facts.bill.billed).minus(price(facts.program, facts.bill.usage).total));
  const addressed = (text: string) => text.replaceAll(ACCOUNT_TOKEN, facts.bill.account);
  let correction = "";
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { value } = await ask(vendor, {
        purpose: "letter.write",
        system: SYSTEM,
        prompt: `FACTS\n${sheet}${correction}`,
        schema: Letter,
        effort: "low",
      });
      const problems = letterProblems(value.letter, sheet, difference);
      if (problems.length === 0) return { letter: addressed(value.letter), author: "agent" };
      correction = `\n\nYour last letter was rejected:\n${problems.map((problem) => `- ${problem}`).join("\n")}`;
    }
  } catch (error) {
    if (!(error instanceof ModelError)) throw error;
  }
  return { letter: addressed(template(sheet, difference)), author: "template" };
}
