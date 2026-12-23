import { describe, expect, it } from "bun:test";
import { checkCitations, type PriceBook, quoteExists } from "./citations";
import { evaluate, FormulaError, parseFormula } from "./formula";
import { D, dollars } from "./money";
import { compile, price, type Reading } from "./program";

const run = (formula: string, names: Record<string, string> = {}) =>
  evaluate(
    parseFormula(formula),
    new Map(Object.entries(names).map(([name, value]) => [name, new D(value)])),
  ).toString();

const page50 = `Service Charge
  Per Customer . . . . . . . . . . $69.28     $216.28
  For all KWH equal to the first 200 times the
  KW of monthly billing demand . . . . . 3.438 cents    2.927 cents
  Per KW . . . . . $3.54   $3.49`;
const page51 = "For the purpose of billing, no demand shall be taken as less than 6 KW.";
const book: PriceBook = {
  id: "k",
  title: "Kingsport",
  pages: new Map([
    [50, page50],
    [51, page51],
  ]),
};

const reading: Reading = {
  quantities: [
    {
      name: "billing_kw",
      label: "Billing demand",
      formula: "max(kw, 6)",
      cites: [{ page: 51, quote: "no demand shall be taken as less than 6 KW" }],
    },
  ],
  charges: [
    {
      part: "base",
      name: "service",
      label: "Service charge",
      formula: "69.28",
      cites: [{ page: 50, quote: "Per Customer $69.28" }],
    },
    {
      part: "base",
      name: "energy",
      label: "Energy, first block",
      formula: "min(kwh, 200 * billing_kw) * 0.03438",
      cites: [{ page: 50, quote: "first 200 times the KW of monthly billing demand . . 3.438 cents" }],
    },
    {
      part: "base",
      name: "demand",
      label: "Demand",
      formula: "billing_kw * 3.54",
      cites: [{ page: 50, quote: "Per KW $3.54" }],
    },
  ],
  minimum: [],
};

describe("formula", () => {
  it("follows ordinary precedence and associativity", () => {
    expect(run("2 + 3 * 4")).toBe("14");
    expect(run("10 - 3 - 2")).toBe("5");
    expect(run("100 / 10 / 2")).toBe("5");
    expect(run("-2 + 5")).toBe("3");
    expect(run("(2 + 3) * 4")).toBe("20");
  });
  it("uses exact decimals", () => {
    expect(run("0.1 + 0.2")).toBe("0.3");
    expect(run("round(1.005, 2)")).toBe("1.01");
  });
  it("evaluates only the chosen branch", () => {
    expect(run("if(kwh > 0, 10 / kwh, 0)", { kwh: "0" })).toBe("0");
  });
  it.each(["process.exit()", "fetch(1)", "a = 1", "constructor(1)", "min(1)", "1 2", "", "1 +", "kwh;", "'x'"])(
    "refuses %j",
    (source) => {
      expect(() => parseFormula(source)).toThrow(FormulaError);
    },
  );
  it("refuses very deep and very long formulas", () => {
    expect(() => parseFormula(`${"(".repeat(40)}1${")".repeat(40)}`)).toThrow(/deeply/);
    expect(() => parseFormula("1+".repeat(400))).toThrow(/longer/);
  });
});

describe("program", () => {
  const program = compile("MGS Secondary", reading);
  it("prices a bill line by line", () => {
    const bill = price(program, { kw: "30", kwh: "6001" });
    expect(bill.lines.map((line) => line.amount.toString())).toEqual(["69.28", "206.28", "106.2"]);
    expect(dollars(bill.total)).toBe("$381.76");
  });
  it("applies the 6 kW floor", () => {
    expect(price(program, { kw: "0", kwh: "0" }).total.toString()).toBe("90.52");
  });
  it("stops when a needed input is missing instead of assuming zero", () => {
    expect(() => price(program, { kwh: "100" })).toThrow(/needs "kw"/);
  });
  it("adds riders on top of the minimum bill", () => {
    // Kingsport sheet 12, 5 kW and no energy. Minimum: 76.59 + 3.51 x 5 = 94.14. Rider: 3.41 x 5 = 17.05.
    const cites = [{ page: 60, quote: "any" }];
    const heating = compile("EHG", {
      quantities: [],
      charges: [
        { name: "service", label: "Service", formula: "76.59", cites, part: "base" },
        { name: "demand", label: "Demand over 30 kW", formula: "3.51 * max(kw - 30, 0)", cites, part: "base" },
        { name: "storm", label: "Storm rider", formula: "3.41 * kw", cites, part: "rider" },
      ],
      minimum: [{ name: "least", label: "Minimum charge", formula: "76.59 + 3.51 * kw", cites }],
    });
    const bill = price(heating, { kw: "5" });
    expect(bill.total.toString()).toBe("111.19");
    expect(bill.lines.map(({ name, amount }) => [name, amount.toString()])).toEqual([
      ["service", "76.59"],
      ["demand", "0"],
      ["least", "17.55"],
      ["storm", "17.05"],
    ]);
  });
  it("applies a minimum bill", () => {
    const floor = compile("x", {
      ...reading,
      minimum: [{ name: "floor", label: "Minimum", formula: "500", cites: [{ page: 50, quote: "Per KW" }] }],
    });
    expect(price(floor, { kw: "6", kwh: "0" }).total.toString()).toBe("500");
  });
  it("refuses names it does not know", () => {
    const bad = structuredClone(reading);
    (bad.charges[2] as { formula: string }).formula = "secret_fee * 2";
    expect(() => compile("x", bad)).toThrow(/unknown quantity "secret_fee"/);
  });
});

describe("citations", () => {
  it("accepts quotes that differ only in layout, and cents turned into dollars", () => {
    expect(checkCitations(book, reading)).toEqual([]);
  });
  it("catches a quote that is on another page", () => {
    const bad = structuredClone(reading);
    (bad.quantities[0]?.cites[0] as { page: number }).page = 50;
    expect(checkCitations(book, bad).map((problem) => problem.step)).toContain("billing_kw");
  });
  it("accepts a quote that skips text only when every piece is on the page, in order", () => {
    expect(quoteExists(book, { page: 50, quote: "Per Customer $69.28 ... Per KW $3.54" })).toBe(true);
    expect(quoteExists(book, { page: 50, quote: "Per KW $3.54 ... Per Customer $69.28" })).toBe(false);
    expect(quoteExists(book, { page: 50, quote: "Per KW $3.54 ... no other charge applies" })).toBe(false);
    expect(quoteExists(book, { page: 50, quote: "..." })).toBe(false);
  });
  it("catches an invented number behind a real quote", () => {
    const bad = structuredClone(reading);
    (bad.charges[2] as { formula: string }).formula = "billing_kw * 3.45";
    expect(checkCitations(book, bad)).toEqual([
      { step: "demand", problem: "The number 3.45 is not in any quoted text" },
    ]);
  });
});
