import { cookies } from "next/headers";
import type { FlowTools } from "@/cases/flow";
import { CaseStore } from "@/cases/store";
import { loadPrograms, recordedAsk } from "./shelf";

let store: Promise<CaseStore> | null = null;
export const caseStore = (): Promise<CaseStore> => {
  store ??= CaseStore.open(new Bun.SQL(process.env.DATABASE_URL ?? "sqlite:///tmp/to-the-cent.db")).catch(
    (error: unknown) => {
      store = null; // Try again on the next request instead of failing until a restart.
      throw error;
    },
  );
  return store;
};

export const flowTools = async (): Promise<FlowTools> => ({
  store: await caseStore(),
  programs: await loadPrograms(),
  investigator: { ask: recordedAsk, vendor: "anthropic", mostTests: 5 },
});

const VISITOR = "ttc_visitor";

/** Each visitor is a tenant of their own, so nobody needs an account and nobody sees another's cases. */
export async function visitor(): Promise<string | null> {
  return (await cookies()).get(VISITOR)?.value ?? null;
}

export async function ensureVisitor(): Promise<string> {
  const known = await visitor();
  if (known) return known;
  const id = crypto.randomUUID();
  (await cookies()).set(VISITOR, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
  });
  return id;
}
