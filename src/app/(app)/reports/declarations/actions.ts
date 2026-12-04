"use server";

import { revalidatePath } from "next/cache";
import { requireCurrent } from "@/lib/current";
import { decimalToMinor } from "@/lib/format";
import { DeclarationError, markDeclared } from "@/micro/declarations";
import { isMicro } from "@/micro/store";

export type DeclareState = { saved?: number; error?: "paid" | "open" | "declared" | "missing" | "read_only" };

/** UF-41: Mark declared with the amount paid. Owner only. */
export async function markDeclaredAction(prev: DeclareState, form: FormData): Promise<DeclareState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner" || !isMicro(workspace)) return { error: "read_only" };
  let paid: bigint;
  try {
    paid = decimalToMinor(
      String(form.get("paid") ?? "")
        .trim()
        .replace(/[\s  €$]/g, "")
        .replace(",", "."),
      workspace.baseCurrency,
    );
  } catch {
    return { error: "paid" };
  }
  try {
    await markDeclared(workspace, session.user.id, String(form.get("period") ?? "").slice(0, 10), paid);
  } catch (e) {
    if (e instanceof DeclarationError) return { error: e.message as DeclareState["error"] };
    throw e;
  }
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}
