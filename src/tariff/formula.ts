import { type Amount, D } from "./money";

/**
 * The billing language. Models write formulas as text and this file decides what they can mean:
 * decimal numbers, named quantities, + - * /, comparisons inside if(), and the functions in
 * FUNCTIONS. There are no loops, no assignments, no I/O and no way to call anything else, so a
 * formula written by a model never needs a sandbox.
 */
export type Expr =
  | { op: "num"; value: Amount }
  | { op: "name"; name: string }
  | { op: "binary"; kind: BinaryKind; left: Expr; right: Expr }
  | { op: "call"; fn: FunctionName; args: Expr[] };

type BinaryKind = "+" | "-" | "*" | "/" | "<" | "<=" | ">" | ">=" | "==";
type FunctionName = "min" | "max" | "round" | "if";
const FUNCTIONS: Record<FunctionName, { min: number; max: number }> = {
  min: { min: 2, max: 6 },
  max: { min: 2, max: 6 },
  round: { min: 1, max: 2 },
  if: { min: 3, max: 3 },
};

const MAX_LENGTH = 600;
const MAX_DEPTH = 24;

export class FormulaError extends Error {
  override name = "FormulaError";
}

const TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([a-z][a-z0-9_]*)|(<=|>=|==|[-+*/(),<>]))/y;

function tokenize(source: string): string[] {
  const tokens: string[] = [];
  const text = source.trimEnd();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (!match) throw new FormulaError(`Unexpected text at position ${at}: "${text.slice(at, at + 12)}"`);
    tokens.push((match[1] ?? match[2] ?? match[3]) as string);
  }
  return tokens;
}

const PRECEDENCE: Record<string, number> = {
  "<": 1,
  "<=": 1,
  ">": 1,
  ">=": 1,
  "==": 1,
  "+": 2,
  "-": 2,
  "*": 3,
  "/": 3,
};

export function parseFormula(source: string): Expr {
  if (source.length > MAX_LENGTH) throw new FormulaError(`Formula is longer than ${MAX_LENGTH} characters`);
  const tokens = tokenize(source);
  let position = 0;
  const peek = () => tokens[position];
  const take = (expected?: string): string => {
    const token = tokens[position++];
    if (token === undefined) throw new FormulaError("Formula ends too early");
    if (expected !== undefined && token !== expected)
      throw new FormulaError(`Expected "${expected}" but found "${token}"`);
    return token;
  };

  const primary = (depth: number): Expr => {
    if (depth > MAX_DEPTH) throw new FormulaError("Formula is nested too deeply");
    const token = take();
    if (/^[\d.]/.test(token)) return { op: "num", value: new D(token) };
    if (token === "(") {
      const inner = expression(0, depth + 1);
      take(")");
      return inner;
    }
    if (token === "-")
      return { op: "binary", kind: "-", left: { op: "num", value: new D(0) }, right: expression(3, depth + 1) };
    if (!/^[a-z]/.test(token)) throw new FormulaError(`Unexpected "${token}"`);
    if (peek() !== "(") return { op: "name", name: token };
    if (!Object.hasOwn(FUNCTIONS, token)) throw new FormulaError(`Unknown function "${token}"`);
    const fn = token as FunctionName;
    take("(");
    const args = [expression(0, depth + 1)];
    while (peek() === ",") {
      take(",");
      args.push(expression(0, depth + 1));
    }
    take(")");
    const { min, max } = FUNCTIONS[fn];
    if (args.length < min || args.length > max) throw new FormulaError(`${fn}() got ${args.length} arguments`);
    return { op: "call", fn, args };
  };

  const expression = (minimum: number, depth: number): Expr => {
    let left = primary(depth);
    for (;;) {
      const token = peek();
      const precedence = token === undefined ? undefined : PRECEDENCE[token];
      if (token === undefined || precedence === undefined || precedence <= minimum) return left;
      take();
      left = { op: "binary", kind: token as BinaryKind, left, right: expression(precedence, depth + 1) };
    }
  };

  const result = expression(0, 0);
  if (position !== tokens.length) throw new FormulaError(`Unexpected "${peek()}" after the end of the formula`);
  return result;
}

export function evaluate(expr: Expr, names: ReadonlyMap<string, Amount>): Amount {
  switch (expr.op) {
    case "num":
      return expr.value;
    case "name": {
      const value = names.get(expr.name);
      if (value === undefined) throw new FormulaError(`Unknown quantity "${expr.name}"`);
      return value;
    }
    case "binary": {
      const left = evaluate(expr.left, names);
      const right = evaluate(expr.right, names);
      switch (expr.kind) {
        case "+":
          return left.plus(right);
        case "-":
          return left.minus(right);
        case "*":
          return left.times(right);
        case "/":
          if (right.isZero()) throw new FormulaError("Division by zero");
          return left.div(right);
        case "<":
          return new D(left.lt(right) ? 1 : 0);
        case "<=":
          return new D(left.lte(right) ? 1 : 0);
        case ">":
          return new D(left.gt(right) ? 1 : 0);
        case ">=":
          return new D(left.gte(right) ? 1 : 0);
        case "==":
          return new D(left.eq(right) ? 1 : 0);
      }
      break;
    }
    case "call": {
      const [first, second, third] = expr.args as [Expr, Expr, Expr];
      switch (expr.fn) {
        case "if":
          return evaluate(evaluate(first, names).isZero() ? third : second, names);
        case "round": {
          const places = second === undefined ? 0 : evaluate(second, names).toNumber();
          if (!Number.isInteger(places) || places < 0 || places > 6)
            throw new FormulaError("round() places must be 0 to 6");
          return evaluate(first, names).toDecimalPlaces(places, D.ROUND_HALF_UP);
        }
        case "min":
          return D.min(...expr.args.map((arg) => evaluate(arg, names)));
        case "max":
          return D.max(...expr.args.map((arg) => evaluate(arg, names)));
      }
    }
  }
}

export function walk(expr: Expr, visit: (node: Expr) => void): void {
  visit(expr);
  if (expr.op === "binary") {
    walk(expr.left, visit);
    walk(expr.right, visit);
  } else if (expr.op === "call") {
    for (const arg of expr.args) walk(arg, visit);
  }
}
