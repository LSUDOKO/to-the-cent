import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Outfit } from "next/font/google";
import type { ReactNode } from "react";
import { Bar } from "./_parts/bar";
import { ReportErrors } from "./_parts/report-errors";
import "./globals.css";

const text = Outfit({ subsets: ["latin"], variable: "--font-text" });
const code = JetBrains_Mono({ subsets: ["latin"], variable: "--font-code", preload: false });

export const viewport: Viewport = { themeColor: "#000000" };

export const metadata: Metadata = {
  metadataBase: new URL("https://to-the-cent.adoranto737.workers.dev"),
  title: { default: "To The Cent", template: "%s | To The Cent" },
  description:
    "Checks electricity bills against the utility's own price book. The AI agents may not judge a bill until they reproduce the utility's own answers to the cent.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${text.variable} ${code.variable}`}>
      <body>
        <div className="meter" aria-hidden="true" />
        <Bar />
        <ReportErrors />
        <main className="wrap">{children}</main>
        <footer className="foot">
          <div className="wrap stack quiet">
            <p className="chrome" aria-hidden="true">
              to the cent
            </p>
            <p>
              Codex, Claude and Gemini read the price book before this site was built, and their answers are recorded.
              The letter for a bill of your own is written live by an open model (gpt-oss-120b), or by code when that
              model is not available. Code does all arithmetic and every check.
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
