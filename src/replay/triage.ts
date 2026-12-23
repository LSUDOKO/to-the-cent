import { type Amount, D, matchesToTheCent, ZERO } from "@/tariff/money";

/** One supply energy charge from a real bill. */
export interface EnergyCharge {
  billId: string;
  month: string;
  serviceClass: string;
  kwh: string;
  charge: string;
  estimated: boolean;
}
export interface PublishedPrice {
  year: string;
  serviceClass: string;
  season: "summer" | "winter";
  /** Thousandths of a dollar per kWh, as published. */
  mills: string;
}

/** Many bills agree with each other on one price that was never published. */
export interface PriceListSuspect {
  year: string;
  serviceClass: string;
  chargedMills: string;
  nearestPublished: PublishedPrice;
  bills: number;
  /** Charged minus what the nearest published price gives, over all those bills. */
  difference: Amount;
}
/** One bill that stands alone at a whole multiple of a published price. */
export interface WorthInvestigating {
  charge: EnergyCharge;
  multiple: number;
  difference: Amount;
}

/**
 * New York has no outside calculator to prove a program against, so nothing here is a
 * `ProvenProgram` and nothing here may lead to a claim. These are the only things it can say.
 */
export interface Triage {
  checked: number;
  matched: number;
  suspects: PriceListSuspect[];
  investigate: WorthInvestigating[];
  unexplained: number;
  noPublishedPrice: number;
}

/** Fewer bills than this could share a price by chance or by belonging to one account. */
const FEWEST_FOR_A_PRICE = 200;
const energyCharge = (mills: string, kwh: string): Amount => new D(mills).times(kwh).div(1000);
const reproduces = (mills: string, { kwh, charge }: EnergyCharge): boolean =>
  matchesToTheCent(energyCharge(mills, kwh), new D(charge));

const groupBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
};

/** A bill big enough to pin its price to a hundredth of a mill votes for that price. */
function mostSharedPrice(charges: readonly EnergyCharge[]): string | null {
  const votes = groupBy(
    charges.filter(({ kwh }) => new D(kwh).gte(2000)),
    ({ kwh, charge }) => new D(charge).div(kwh).times(1000).toFixed(2),
  );
  const [winner] = [...votes].sort(([, a], [, b]) => b.length - a.length);
  return winner?.[0] ?? null;
}

export function triage(charges: readonly EnergyCharge[], published: readonly PublishedPrice[]): Triage {
  const result: Triage = { checked: 0, matched: 0, suspects: [], investigate: [], unexplained: 0, noPublishedPrice: 0 };
  const priceKey = (year: string, serviceClass: string) => `${year}/${serviceClass}`;
  const prices = groupBy(published, ({ year, serviceClass }) => priceKey(year, serviceClass));

  for (const [key, group] of groupBy(charges, (c) => priceKey(c.month.slice(0, 4), c.serviceClass))) {
    const [first, ...others] = prices.get(key) ?? [];
    if (!first) {
      result.noPublishedPrice += group.length;
      continue;
    }
    result.checked += group.length;
    let left = group.filter((charge) => ![first, ...others].some(({ mills }) => reproduces(mills, charge)));
    result.matched += group.length - left.length;

    for (let shared = mostSharedPrice(left); shared; shared = mostSharedPrice(left)) {
      const chargedMills = shared;
      const explained = left.filter((charge) => reproduces(chargedMills, charge));
      if (explained.length < FEWEST_FOR_A_PRICE) break;
      const distance = ({ mills }: PublishedPrice) => new D(mills).minus(chargedMills).abs();
      const nearest = others.reduce((best, next) => (distance(next).lt(distance(best)) ? next : best), first);
      result.suspects.push({
        year: first.year,
        serviceClass: first.serviceClass,
        chargedMills,
        nearestPublished: nearest,
        bills: explained.length,
        difference: explained.reduce(
          (sum, { kwh, charge }) => sum.plus(charge).minus(energyCharge(nearest.mills, kwh)),
          ZERO,
        ),
      });
      left = left.filter((charge) => !explained.includes(charge));
    }

    for (const charge of left) {
      const multiple = [2, 3].find((times) =>
        [first, ...others].some(({ mills }) => reproduces(new D(mills).times(times).toString(), charge)),
      );
      if (multiple === undefined) {
        result.unexplained++;
        continue;
      }
      const difference = new D(charge.charge).times(multiple - 1).div(multiple);
      result.investigate.push({ charge, multiple, difference });
    }
  }
  return result;
}
