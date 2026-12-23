import type { Metadata } from "next";
import { triage } from "@/replay/triage";
import { loadNewYorkCharges, loadNewYorkPrices } from "@/sources/new-york";
import { D, dollars, ZERO } from "@/tariff/money";
import { Amounts } from "../_parts/amounts";

export const metadata: Metadata = { title: "Real bills" };
export const dynamic = "force-static";

const count = (value: number): string => value.toLocaleString("en-US");

export default async function RealBills() {
  const result = triage(await loadNewYorkCharges(), await loadNewYorkPrices());
  const above = result.investigate.reduce((sum, { difference }) => sum.plus(difference), ZERO);
  const estimated = result.investigate.filter(({ charge }) => charge.estimated).length;
  return (
    <div className="gap-large">
      <header className="stack">
        <h1>{count(result.checked)} real charges, checked against the published price</h1>
        <p>
          These are the supply energy charges of the New York City Housing Authority, from public records.{" "}
          {count(result.matched)} of them, {new D(result.matched).div(result.checked).times(100).toFixed(1)}%, match the
          price the state published to the cent.
        </p>
      </header>
      <section className="stack">
        <h2>When thousands of bills are “wrong” together, suspect the price list</h2>
        <p>
          A simple checker would report each of these bills as an overcharge or an undercharge. But they all agree with
          each other on one price. A typing error in the published list would explain that. The state has not confirmed
          it.
        </p>
        {result.suspects.map(({ year, serviceClass, chargedMills, nearestPublished, bills, difference }) => (
          <div className="panel" key={`${year}-${serviceClass}`}>
            <div className="stack">
              <h3>
                {year}, service class {serviceClass}: {count(bills)} bills
              </h3>
              <Amounts
                claimed={{ label: "Charged for 1,000 kWh", amount: new D(chargedMills) }}
                correct={{ label: `Published ${nearestPublished.season} price`, amount: new D(nearestPublished.mills) }}
                difference={{ label: "Difference over all these bills", amount: difference }}
              />
            </div>
          </div>
        ))}
      </section>
      <section className="stack">
        <h2>When one bill stands alone, ask a person</h2>
        <p>
          {result.investigate.length} bills are at exactly two or three times a published price, {dollars(above)} above
          it in total. {estimated} of them are marked as estimated, so a later bill may have corrected them.
        </p>
      </section>
      <section className="stack">
        <h2>What this does not show</h2>
        <p>
          {count(result.unexplained)} charges are not explained. Many may be time-of-day accounts, which these records
          cannot check. New York publishes no bill calculator, so no price book is proven here and no letter can be
          written. The city’s data had no rows for 2018.
        </p>
      </section>
    </div>
  );
}
