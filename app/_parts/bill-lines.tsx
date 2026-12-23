import { decidingFirst } from "@/tariff/citations";
import { dollars } from "@/tariff/money";
import type { PricedBill } from "@/tariff/program";

/** Printed price lists fill the gap before a price with dots. They say nothing, so they are not shown. */
const withoutLeaders = (quote: string): string => quote.replace(/(?:\s*\.){3,}\s*/g, " … ");

/** Each charge with the sentence of the price book that sets it. */
export function BillLines({ bill }: { bill: PricedBill }) {
  return (
    <table className="lines">
      <thead>
        <tr>
          <th scope="col">Charge, and where the price book sets it</th>
          <th scope="col" className="money">
            Amount
          </th>
        </tr>
      </thead>
      <tbody>
        {bill.lines.map(({ name, label, amount, formula, cites }) => {
          const [cite] = decidingFirst(formula, cites);
          return (
            <tr key={name}>
              <th scope="row">
                {label}
                {cite && (
                  <span className="quote">
                    Page {cite.page}: “{withoutLeaders(cite.quote)}”
                  </span>
                )}
              </th>
              <td className="money">{dollars(amount)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
