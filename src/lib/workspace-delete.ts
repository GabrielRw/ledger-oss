import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { disconnect } from "@/integrations/connections";
import { revokeGrant } from "@/integrations/oauth/grants";

/**
 * UF-38 Delete workspace (PLT-5). Tokens go first (SPEC.md → Security):
 * every connection is disconnected while its key or token still works, so
 * the RevenueCat webhook Ledger made is removed through the API, then every
 * OAuth grant is wiped. Then the workspace row goes, and everything in it
 * with it: every table holding its data cascades from it. People stay: the
 * owner, partners and accountants keep their sign-in, without this workspace.
 * Neither provider has an endpoint to revoke an install, so the owner removes
 * the app in Stripe and the OAuth access in RevenueCat themselves.
 */
export async function deleteWorkspace(workspace: Workspace, actorUserId: string): Promise<{ connections: number; grants: number }> {
  const connections = await db.select({ id: schema.connection.id }).from(schema.connection).where(eq(schema.connection.workspaceId, workspace.id));
  for (const c of connections) {
    try {
      await disconnect(c.id, workspace.id, actorUserId);
    } catch (e) {
      // A provider that can't be reached doesn't keep the data here: the row and its secrets go below anyway.
      console.error("[workspace] disconnect before delete:", c.id, e instanceof Error ? e.message : e);
    }
  }
  const grants = await db.select({ id: schema.oauthGrant.id }).from(schema.oauthGrant).where(eq(schema.oauthGrant.workspaceId, workspace.id));
  for (const g of grants) await revokeGrant(g.id);
  await db.delete(schema.workspace).where(eq(schema.workspace.id, workspace.id));
  console.info("[workspace] deleted", workspace.id);
  return { connections: connections.length, grants: grants.length };
}
