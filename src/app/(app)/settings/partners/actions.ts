"use server";

import { revalidatePath } from "next/cache";
import { requireCurrent } from "@/lib/current";
import { PartnerError, savePartner } from "@/partners/store";
import { createInvite, InviteError, removeAccess } from "@/team/invites";

export type PartnerState = { saved?: number; error?: "name" | "email" | "rate" | "read_only" | "invalid" };

/** Add partner (UF-12): a name and, optionally, an email for statements and an invite later. */
export async function savePartnerAction(prev: PartnerState, form: FormData): Promise<PartnerState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const id = String(form.get("id") ?? "");
  try {
    await savePartner(workspace.id, session.user.id, /^[0-9a-f-]{36}$/.test(id) ? id : null, {
      name: String(form.get("name") ?? "").slice(0, 200),
      email: String(form.get("email") ?? "").slice(0, 300) || null,
      ...(form.has("taxRate") ? { taxRate: String(form.get("taxRate") ?? "").slice(0, 20) || null } : {}),
    });
  } catch (e) {
    if (e instanceof PartnerError) return { error: e.message === "name" || e.message === "email" || e.message === "rate" ? e.message : "invalid" };
    throw e;
  }
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}

export type InviteState = { sent?: number; removed?: number; error?: "email" | "partner" | "owner" | "read_only" | "invalid" };

/** UF-32: Invite → an email with a link, for a partner (their projects) or an accountant (everything, read-only). */
export async function inviteAction(prev: InviteState, form: FormData): Promise<InviteState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const role = String(form.get("role") ?? "") === "accountant" ? "accountant" : "cofounder";
  const partnerId = String(form.get("partnerId") ?? "");
  try {
    await createInvite(workspace, session.user.id, { email: String(form.get("email") ?? "").slice(0, 300), role, partnerId: /^[0-9a-f-]{36}$/.test(partnerId) ? partnerId : null });
  } catch (e) {
    if (e instanceof InviteError) return { error: e.message === "email" || e.message === "partner" ? e.message : "invalid" };
    throw e;
  }
  revalidatePath("/settings", "layout");
  return { sent: (prev.sent ?? 0) + 1 };
}

/** Disconnect: the partner or accountant can't sign in to the workspace any more; what they did stays. */
export async function removeAccessAction(prev: InviteState, form: FormData): Promise<InviteState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const userId = String(form.get("userId") ?? "").slice(0, 100);
  if (!userId || userId === session.user.id) return { error: "owner" };
  try {
    await removeAccess(workspace, session.user.id, userId);
  } catch (e) {
    if (e instanceof InviteError) return { error: "owner" };
    throw e;
  }
  revalidatePath("/settings", "layout");
  return { removed: (prev.removed ?? 0) + 1 };
}
