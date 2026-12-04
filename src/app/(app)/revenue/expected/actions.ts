"use server";

import { revalidatePath } from "next/cache";
import { parseIsoDay } from "@/lib/calendar";
import { requireCurrent } from "@/lib/current";
import { decimalToMinor } from "@/lib/format";
import { checkMicroAlerts } from "@/micro/alerts";
import { markReceived, PaymentError } from "@/micro/payments";
import { tracksReceipts } from "@/lib/basis";

export type ReceiveState = { saved?: number; error?: "amount" | "date" | "closed" | "missing" | "read_only" };

const text = (form: FormData, key: string, max = 40) => String(form.get(key) ?? "").trim().slice(0, max);

/** UF-40: Mark received → the bank amount and day. Owner only, when counting by received date. */
export async function markReceivedAction(prev: ReceiveState, form: FormData): Promise<ReceiveState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner" || !tracksReceipts(workspace)) return { error: "read_only" };
  let amount: bigint;
  try {
    amount = decimalToMinor(text(form, "amount").replace(/[\s\u00a0\u202f€$]/g, "").replace(",", "."), workspace.baseCurrency);
  } catch {
    return { error: "amount" };
  }
  const on = parseIsoDay(text(form, "on", 10));
  if (on === null) return { error: "date" };
  try {
    await markReceived(workspace, session.user.id, text(form, "store", 20), text(form, "period", 10), amount, on);
  } catch (e) {
    if (e instanceof PaymentError) return { error: e.message === "closed" ? "closed" : e.message === "amount" ? "amount" : "missing" };
    throw e;
  }
  // Received revenue moved: a threshold may have just been passed (UF-42).
  await checkMicroAlerts(workspace).catch((e: unknown) => console.error("[micro] alerts:", e instanceof Error ? e.message : e));
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}
