"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Bill } from "@/cases/case";
import { advance, decide, openCase, recordCredit } from "@/cases/flow";
import { InvalidTransition } from "@/cases/state";
import { USAGE_NAMES, type UsageName } from "@/tariff/program";
import { caseStore, ensureVisitor, flowTools, visitor } from "@/web/cases";

const Amount = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/);

export async function openCaseFromForm(form: FormData): Promise<void> {
  const text = (name: string) => String(form.get(name) ?? "");
  const usage = Object.fromEntries(
    (Object.keys(USAGE_NAMES) as UsageName[]).filter((name) => text(name) !== "").map((name) => [name, text(name)]),
  );
  const bill = Bill.parse({
    account: "EXAMPLE-0001",
    schedule: text("schedule"),
    month: "2026-11",
    usage,
    billed: Amount.parse(text("billed")),
    estimated: form.has("estimated"),
  });
  const ref = { tenant: await ensureVisitor(), caseId: crypto.randomUUID() };
  const tools = await flowTools();
  await openCase(tools, ref, bill);
  await advance(tools, ref);
  redirect(`/cases/${ref.caseId}`);
}

async function change(
  form: FormData,
  act: (ref: { tenant: string; caseId: string }) => Promise<unknown>,
): Promise<void> {
  const tenant = await visitor();
  const caseId = z.uuid().parse(form.get("case"));
  if (!tenant) redirect("/cases");
  try {
    await act({ tenant, caseId });
  } catch (error) {
    // Someone pressed twice, or another tab was faster. The page shows where the case is now.
    if (!(error instanceof InvalidTransition)) throw error;
  }
  revalidatePath(`/cases/${caseId}`);
}

export async function decideCase(form: FormData): Promise<void> {
  const by = z.string().trim().min(1).max(80).parse(form.get("by"));
  const note = z
    .string()
    .trim()
    .max(500)
    .parse(form.get("note") ?? "");
  const approve = form.get("decision") === "approve";
  await change(form, async (ref) => decide(await caseStore(), ref, by, approve, note));
}

export async function creditCase(form: FormData): Promise<void> {
  const amount = Amount.parse(form.get("amount"));
  const onBill = z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .parse(form.get("month"));
  await change(form, async (ref) => recordCredit(await caseStore(), ref, amount, onBill));
}
