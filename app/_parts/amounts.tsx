import { type Amount, dollars } from "@/tariff/money";

/** Marks the digits of `text` that differ from `other` when both are set on the same decimal point. */
function Digits({ text, other }: { text: string; other: string }) {
  const width = Math.max(text.length, other.length);
  const compare = other.padStart(width);
  return (
    <>
      {[...text.padStart(width)].map((digit, place) => {
        const key = width - place;
        const differs = /\d/.test(digit) && digit !== compare[place];
        return differs ? <mark key={key}>{digit}</mark> : digit;
      })}
    </>
  );
}

interface Row {
  label: string;
  amount: Amount;
}

/** The first amount is compared with the second. Without a difference nothing is marked. */
export function Amounts({ claimed, correct, difference }: { claimed: Row; correct: Row; difference?: Row }) {
  const [a, b] = [dollars(claimed.amount), dollars(correct.amount)];
  return (
    <dl className="amounts">
      <dt>{claimed.label}</dt>
      <dd>
        <Digits text={a} other={b} />
      </dd>
      <dt>{correct.label}</dt>
      <dd>{b}</dd>
      {difference && (
        <>
          <dt>{difference.label}</dt>
          <dd className="small">{dollars(difference.amount)}</dd>
        </>
      )}
    </dl>
  );
}
