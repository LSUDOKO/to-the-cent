import { triage } from "@/replay/triage";
import { loadNewYorkCharges, loadNewYorkPrices } from "@/sources/new-york";
import { D, dollars, ZERO } from "@/tariff/money";

/** Check every real supply energy charge against the published price list. No model is involved. */
const result = triage(await loadNewYorkCharges(), await loadNewYorkPrices());
const share = new D(result.matched).div(result.checked).times(100).toFixed(1);
const held = result.investigate.reduce((sum, { difference }) => sum.plus(difference), ZERO);
const estimated = result.investigate.filter(({ charge }) => charge.estimated).length;
process.stdout.write(
  `${[
    `${result.checked} charges checked, ${result.matched} match the published price to the cent (${share}%)`,
    ...result.suspects.map(
      ({ year, serviceClass, chargedMills, nearestPublished, bills, difference }) =>
        `PRICE LIST SUSPECT ${year} class ${serviceClass}: ${bills} bills agree on ${chargedMills} mills, published ${nearestPublished.season} price is ${nearestPublished.mills}. Difference ${dollars(difference)}`,
    ),
    `WORTH INVESTIGATING ${result.investigate.length} bills at two or three times the published price, ${dollars(held)} above it, ${estimated} marked estimated`,
    `${result.unexplained} not explained. ${result.noPublishedPrice} had no published price`,
  ].join("\n")}\n`,
);
