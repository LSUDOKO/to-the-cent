import type { Metadata } from "next";
import { loadTitles } from "@/web/shelf";
import { CasePage } from "../_parts/case-page";

export const metadata: Metadata = { title: "Case" };

export default async function Case() {
  return <CasePage titles={await loadTitles()} />;
}
