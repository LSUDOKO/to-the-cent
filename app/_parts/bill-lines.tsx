import { dollars } from "@/tariff/money";
import type { PricedBill } from "@/tariff/program";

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
        {bill.lines.map(({ name, label, amount, cites: [cite] }) => (
          <tr key={name}>
            <th scope="row">
              {label}
              {cite && (
                <span className="quote">
                  Page {cite.page}: “{cite.quote}”
                </span>
              )}
            </th>
            <td className="money">{dollars(amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
