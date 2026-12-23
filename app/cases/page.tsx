import type { Metadata } from "next";
import { loadTitles } from "@/web/shelf";
import { CaseList } from "../_parts/case-list";

export const metadata: Metadata = { title: "Your cases" };

export default async function Cases() {
  return (
    <div className="stack">
      <h1>Your cases</h1>
      <CaseList titles={await loadTitles()} />
    </div>
  );
}
