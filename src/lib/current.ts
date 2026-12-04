import { redirect } from "next/navigation";
import { cache } from "react";
import { getSession, type Session } from "./auth";
import { setRequestLocale } from "./locale.server";
import { getCurrentWorkspace, type WorkspaceWithRole } from "./workspace";

export type Current = { session: Session; workspace: WorkspaceWithRole };

/**
 * Session + current workspace for the request, memoised per render so the
 * layout and the page share one lookup. Redirects when either is missing.
 */
export const requireCurrent = cache(async (): Promise<Current> => {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace) redirect("/onboarding/workspace");
  // Every word drawn after this, in this request, is in the workspace's language.
  setRequestLocale(workspace.locale);
  return { session, workspace };
});
