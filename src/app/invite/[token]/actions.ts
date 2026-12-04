"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { WORKSPACE_COOKIE } from "@/lib/workspace";
import { acceptInvite, InviteError } from "@/team/invites";

export type AcceptState = { error?: "invalid" | "email" };

/** UF-32: Continue → join the workspace with the invite's role, and open it. */
export async function acceptInviteAction(_prev: AcceptState, form: FormData): Promise<AcceptState> {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  let workspaceId: string;
  try {
    workspaceId = await acceptInvite(String(form.get("token") ?? ""), { id: session.user.id, email: session.user.email });
  } catch (e) {
    if (e instanceof InviteError) return { error: e.message === "email" ? "email" : "invalid" };
    throw e;
  }
  (await cookies()).set(WORKSPACE_COOKIE, workspaceId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect("/");
}
