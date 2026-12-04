"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireCurrent } from "@/lib/current";
import { isElevated, sendReauthLink } from "@/lib/reauth";
import { WORKSPACE_COOKIE } from "@/lib/workspace";
import { deleteWorkspace } from "@/lib/workspace-delete";

export type DeleteState = { linkSent?: true; error?: "name" | "read_only" };

/** UF-38: Delete workspace → its name typed → re-auth (a link by email, or a passkey) → tokens revoked, data erased. */
export async function deleteWorkspaceAction(_prev: DeleteState, form: FormData): Promise<DeleteState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  if (String(form.get("name") ?? "").trim() !== workspace.name.trim()) return { error: "name" };
  if (!(await isElevated(session))) {
    await sendReauthLink(session, "/settings/data?delete=1");
    return { linkSent: true };
  }
  await deleteWorkspace(workspace, session.user.id);
  (await cookies()).delete(WORKSPACE_COOKIE);
  redirect("/");
}
