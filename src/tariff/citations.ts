import { type Expr, parseFormula, walk } from "./formula";
import { D } from "./money";
import type { Citation, Reading } from "./program";

export interface PriceBook {
  id: string;
  title: string;
  pages: ReadonlyMap<number, string>;
}

/** Drop layout noise (dot leaders, column gaps, line breaks) so a quote can be compared as words. */
export const normalize = (text: string): string =>
  text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/(?:\s*\.){2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

export interface CitationProblem {
  step: string;
  problem: string;
}

const quoteExists = (book: PriceBook, cite: Citation): boolean =>
  normalize(book.pages.get(cite.page) ?? "").includes(normalize(cite.quote));

const numbersIn = (text: string) =>
  [...normalize(text).matchAll(/\d[\d,]*(?:\.\d+)?|\.\d+/g)].map((match) => new D(match[0].replaceAll(",", "")));

/** 0 and 1 are structure. Any other number in a formula is a claim about the price book. */
function uncitedNumbers(expr: Expr, quotes: string): string[] {
  const cited = numbersIn(quotes);
  const missing: string[] = [];
  walk(expr, (node) => {
    if (node.op !== "num" || node.value.eq(0) || node.value.eq(1)) return;
    const inText = cited.some((number) => number.eq(node.value) || number.div(100).eq(node.value));
    if (!inText) missing.push(node.value.toString());
  });
  return missing;
}

/**
 * Two checks, both by code: every quote is really on the page it names, and every number in a
 * formula appears in that step's quotes, either as written or converted from cents or percent.
 */
export function checkCitations(book: PriceBook, reading: Reading): CitationProblem[] {
  const problems: CitationProblem[] = [];
  for (const step of [...reading.quantities, ...reading.charges, ...reading.minimum]) {
    for (const cite of step.cites) {
      if (!quoteExists(book, cite))
        problems.push({ step: step.name, problem: `Page ${cite.page} does not contain "${cite.quote}"` });
    }
    const quotes = step.cites
      .filter((cite) => quoteExists(book, cite))
      .map((cite) => cite.quote)
      .join(" | ");
    for (const number of uncitedNumbers(parseFormula(step.formula), quotes)) {
      problems.push({ step: step.name, problem: `The number ${number} is not in any quoted text` });
    }
  }
  return problems;
}
