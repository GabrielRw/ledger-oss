import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { finishRevenueCatOAuth, finishStripeOAuth } from "./connect";
import { takeState } from "./grants";
import { OAuthError, type OAuthProvider } from "./providers";

/**
 * Where the owner lands after the provider's consent screen. Every failure
 * goes back to Connect with a reason; nothing about tokens reaches the URL.
 */
export async function connectionsOf(provider: OAuthProvider, userId: string, q: { code: string | null; state: string | null; error: string | null }): Promise<string> {
  const fail = (reason: string) => `/settings/sources?connect=${provider}&error=${encodeURIComponent(reason)}`;
  if (!q.state) return fail("state");
  let pending;
  try {
    pending = await takeState(q.state, userId, provider);
  } catch {
    return fail("state");
  }
  if (q.error || !q.code) return fail(q.error === "access_denied" ? "denied" : "error");
  // The owner must still own the workspace the sign-in started in.
  const [member] = await db
    .select({ role: schema.membership.role })
    .from(schema.membership)
    .where(and(eq(schema.membership.workspaceId, pending.workspaceId), eq(schema.membership.userId, userId)))
    .limit(1);
  if (member?.role !== "owner") return fail("forbidden");
  try {
    if (provider === "stripe") {
      const id = await finishStripeOAuth(pending, userId, q.code);
      return `/settings/sources?connection=${id}&connected=1`;
    }
    const done = await finishRevenueCatOAuth(pending, userId, q.code);
    if ("connectionId" in done) return `/settings/sources?connection=${done.connectionId}&connected=1`;
    return `/settings/sources?pick=${done.grantId}`;
  } catch (e) {
    if (e instanceof OAuthError) return fail(e.code);
    console.error("[oauth] callback failed:", e instanceof Error ? e.message : e);
    return fail("error");
  }
}
