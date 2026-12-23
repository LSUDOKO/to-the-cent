import type { Metadata } from "next";
import { Barlow, Barlow_Semi_Condensed } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

const text = Barlow({ subsets: ["latin"], weight: ["400", "600"], variable: "--font-text" });
const figure = Barlow_Semi_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-figure" });

export const metadata: Metadata = {
  title: { default: "To The Cent", template: "%s | To The Cent" },
  description:
    "Checks electricity bills against the utility's own price book. The AI agents may not judge a bill until they reproduce the utility's own answers to the cent.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${text.variable} ${figure.variable}`}>
      <body>
        <header className="masthead">
          <nav className="wrap" aria-label="Main">
            <Link href="/" className="name">
              To The Cent
            </Link>
            <Link href="/">Check a bill</Link>
            <Link href="/cases">Your cases</Link>
            <Link href="/price-books">Price books</Link>
            <Link href="/real-bills">Real bills</Link>
            <Link href="/results">Results</Link>
          </nav>
        </header>
        <main className="wrap">{children}</main>
        <footer className="foot">
          <div className="wrap stack quiet">
            <p>
              Agent answers on this site are recorded from live runs of Codex, Claude and Gemini. The arithmetic and
              every check run live.
            </p>
            <p>
              Example prices are from the Kingsport Power tariff of November 2026. This project is not connected to the
              utility.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
