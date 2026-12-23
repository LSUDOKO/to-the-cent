import Decimal from "decimal.js";

/** Bills are money. Every amount in this codebase is an exact decimal, never a float. */
export const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Amount = Decimal;

export const ZERO: Amount = new D(0);
export const toCents = (amount: Amount): Amount => amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

/**
 * The utility's own calculator rounds most lines to the cent but leaves some rider lines
 * unrounded, so two correct bills can differ by one cent. That is the only slack allowed.
 */
export const ONE_CENT: Amount = new D("0.01");
export const matchesToTheCent = (a: Amount, b: Amount): boolean => a.minus(b).abs().lte(ONE_CENT);

export const dollars = (amount: Amount): string => {
  const [whole = "0", cents = "00"] = amount.abs().toFixed(2).split(".");
  const sign = amount.isNegative() && !amount.isZero() ? "-" : "";
  return `${sign}$${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${cents}`;
};
