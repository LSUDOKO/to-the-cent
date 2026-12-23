import Link from "next/link";

export default function NotFound() {
  return (
    <div className="stack">
      <h1>There is no page here</h1>
      <p>The address may be mistyped, or the page may have moved.</p>
      <p>
        <Link className="button glass" href="/">
          Check a bill
        </Link>
      </p>
    </div>
  );
}
