"use server";

import { revalidatePath } from "next/cache";
import { storeFile, ExpenseError } from "@/expenses/store";
import { parseTypedAmount } from "@/lib/bank";
import { parseIsoDay } from "@/lib/calendar";
import { requireCurrent } from "@/lib/current";
import { PayoutError, recordPayout } from "@/payouts/store";

/** UF-29 / UF-45: Record → amount (full or partial), date, method, proof → Save. The app records; it never pays. */

export type PayoutState = { saved?: number; error?: "partner" | "amount" | "date" | "period" | "proof" | "read_only" | "invalid" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text = (form: FormData, key: string, max = 200) => String(form.get(key) ?? "").slice(0, max);

export async function recordPayoutAction(prev: PayoutState, form: FormData): Promise<PayoutState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const partnerId = text(form, "partnerId", 40);
  const projectId = text(form, "projectId", 40);
  if (!UUID.test(partnerId) || !UUID.test(projectId)) return { error: "partner" };
  const amount = parseTypedAmount(text(form, "amount", 40), workspace.locale === "fr-FR" ? "fr-FR" : "en-US", workspace.baseCurrency);
  if (amount === null || amount <= 0n) return { error: "amount" };
  const paidAt = parseIsoDay(text(form, "paidAt", 10));
  if (paidAt === null) return { error: "date" };
  const period = text(form, "period", 7);
  if (period !== "" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return { error: "period" };
  try {
    const proof = form.get("proof");
    const attached = proof instanceof File && proof.size > 0;
    // Micro mode: the partner invoices their share, and the payout keeps that invoice (UF-45).
    if (!attached && workspace.regime === "micro_fr") return { error: "proof" };
    const proofId = attached ? await storeFile(workspace.id, proof) : null;
    await recordPayout(workspace, session.user.id, {
      partnerId,
      projectId,
      period: period || null,
      amount,
      paidAt,
      method: text(form, "method", 80) || null,
      note: text(form, "note", 2000) || null,
      proofId,
    });
  } catch (e) {
    if (e instanceof ExpenseError) return { error: "proof" };
    if (e instanceof PayoutError) return { error: e.message === "amount" ? "amount" : "partner" };
    throw e;
  }
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}
