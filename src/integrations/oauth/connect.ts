import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection, OauthGrant } from "@/db/schema";
import { suggestProjects, upsertSources } from "@/ingest/sources";
import { audit } from "@/lib/audit";
import { decrypt, encrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { startBackfill } from "../connections";
import { RevenueCatClient } from "../revenuecat/client";
import { appSourceKey, checkRevenueCatAccess, createRevenueCatWebhook, suggestAppProjects } from "../revenuecat/sync";
import type { RCApp, RCProject } from "../revenuecat/types";
import { StripeClient } from "../stripe/client";
import { checkStripeAccess } from "../stripe/scopes";
import { createGrant, grantAccessToken, revokeGrant, type PendingSignIn } from "./grants";
import { exchangeCode, OAuthError } from "./providers";

/**
 * UF-02 and UF-04: the end of a provider sign-in. A Stripe App install
 * becomes one connection; a RevenueCat consent becomes a grant the owner
 * picks projects from, one connection each. Both then work like a key
 * connection: sources, suggested projects, a webhook, a backfill.
 */

/** Grants no connection uses any more are forgotten. */
async function revokeIfUnused(grantId: string | null): Promise<void> {
  if (!grantId) return;
  const [used] = await db.select({ id: schema.connection.id }).from(schema.connection).where(eq(schema.connection.grantId, grantId)).limit(1);
  if (!used) await revokeGrant(grantId);
}

/** UF-02: Stripe consent → back in the app, Syncing, then Connected. Returns the connection. */
export async function finishStripeOAuth(pending: PendingSignIn, userId: string, code: string): Promise<string> {
  const tokens = await exchangeCode("stripe", { code });
  if (!tokens.livemode && !env.stripe.allowTestMode) throw new OAuthError("test_mode");
  const account = tokens.subject as string;
  if (pending.connectionId) {
    const [conn] = await db
      .select()
      .from(schema.connection)
      .where(and(eq(schema.connection.id, pending.connectionId), eq(schema.connection.workspaceId, pending.workspaceId)))
      .limit(1);
    if (!conn || conn.externalAccountId !== account) throw new OAuthError("account");
  }
  const check = await checkStripeAccess(new StripeClient(tokens.accessToken), tokens.livemode, account);
  if (!check.ok) throw new OAuthError(check.reason);

  const grant = await createGrant(pending.workspaceId, userId, "stripe", tokens);
  const [before] = await db
    .select({ grantId: schema.connection.grantId })
    .from(schema.connection)
    .where(and(eq(schema.connection.workspaceId, pending.workspaceId), eq(schema.connection.provider, "stripe"), eq(schema.connection.externalAccountId, account)))
    .limit(1);
  const values = { label: check.accountName, auth: "oauth" as const, tokenEnc: "", grantId: grant.id, status: "syncing" as const, statusMessage: null, livemode: tokens.livemode, updatedAt: new Date() };
  const [conn] = await db
    .insert(schema.connection)
    .values({ workspaceId: pending.workspaceId, provider: "stripe", externalAccountId: account, ...values })
    .onConflictDoUpdate({ target: [schema.connection.workspaceId, schema.connection.provider, schema.connection.externalAccountId], set: values })
    .returning();
  if (!conn) throw new Error("Connection was not created.");
  if (before?.grantId && before.grantId !== grant.id) await revokeIfUnused(before.grantId);

  const sources = await upsertSources(conn, [{ kind: "stripe_account", externalId: conn.externalAccountId, name: conn.label }]);
  await suggestProjects(conn, [...sources.values()]);
  await audit(pending.workspaceId, userId, pending.connectionId ? "connection.reconnect" : "connection.connect", `connection:${conn.id}`, { after: { provider: "stripe", auth: "oauth", account } });
  await startBackfill(conn.id);
  return conn.id;
}

/**
 * UF-04: RevenueCat consent → a grant. A reconnect goes straight back to its
 * connection; a new sign-in returns the grant for the owner to pick projects.
 */
export async function finishRevenueCatOAuth(pending: PendingSignIn, userId: string, code: string): Promise<{ grantId: string } | { connectionId: string }> {
  const tokens = await exchangeCode("revenuecat", { code, codeVerifier: pending.codeVerifier });
  const grant = await createGrant(pending.workspaceId, userId, "revenuecat", tokens);
  if (!pending.connectionId) return { grantId: grant.id };

  const [conn] = await db
    .select()
    .from(schema.connection)
    .where(and(eq(schema.connection.id, pending.connectionId), eq(schema.connection.workspaceId, pending.workspaceId)))
    .limit(1);
  const projects = await grantProjects(grant);
  if (!conn || !projects.some((p) => p.id === conn.externalAccountId)) {
    await revokeGrant(grant.id);
    throw new OAuthError("account");
  }
  await db
    .update(schema.connection)
    .set({ auth: "oauth", tokenEnc: "", grantId: grant.id, status: "syncing", statusMessage: null, updatedAt: new Date() })
    .where(eq(schema.connection.id, conn.id));
  await revokeIfUnused(conn.grantId);
  await audit(pending.workspaceId, userId, "connection.reconnect", `connection:${conn.id}`, { after: { provider: "revenuecat", auth: "oauth" } });
  await startBackfill(conn.id);
  return { connectionId: conn.id };
}

/** The projects a RevenueCat grant may read (the ones chosen on RevenueCat's consent screen). */
export async function grantProjects(grant: Pick<OauthGrant, "id">): Promise<RCProject[]> {
  const client = new RevenueCatClient(() => grantAccessToken(grant.id));
  const out: RCProject[] = [];
  for await (const p of client.list<RCProject>("/projects")) out.push(p);
  return out;
}

export type PickResult = { ok: true; connectionIds: string[]; webhookCreated: boolean } | { ok: false; reason: "missing_scopes" | "invalid_key" | "unreachable" | "none" };

/** UF-04: the projects picked → one connection each, apps as sources and suggested projects, the webhook, a backfill. */
export async function connectRevenueCatProjects(workspaceId: string, userId: string, grant: OauthGrant, projectIds: readonly string[]): Promise<PickResult> {
  if (projectIds.length === 0) return { ok: false, reason: "none" };
  const check = await checkRevenueCatAccess(new RevenueCatClient(() => grantAccessToken(grant.id)));
  if (!check.ok) return { ok: false, reason: check.reason };
  const picked = check.projects.filter((p) => projectIds.includes(p.project.id));
  if (picked.length === 0) return { ok: false, reason: "none" };

  const ids: string[] = [];
  let webhookCreated = true;
  for (const { project, apps } of picked) {
    const { conn, previousGrantId } = await upsertOAuthProject(workspaceId, grant.id, project);
    ids.push(conn.id);
    // A project that was on another grant now uses this one; a grant nobody uses any more goes.
    if (previousGrantId && previousGrantId !== grant.id) await revokeIfUnused(previousGrantId);
    await linkApps(conn, project, apps);
    if (!conn.webhookExternalId && conn.webhookAuthEnc) {
      const webhookId = await createRevenueCatWebhook(conn, decrypt(conn.webhookAuthEnc, env.encryptionKey));
      if (webhookId) await db.update(schema.connection).set({ webhookExternalId: webhookId }).where(eq(schema.connection.id, conn.id));
      else webhookCreated = false;
    }
    await audit(workspaceId, userId, "connection.connect", `connection:${conn.id}`, { after: { provider: "revenuecat", auth: "oauth", project: project.id } });
    await startBackfill(conn.id);
  }
  return { ok: true, connectionIds: ids, webhookCreated };
}

async function upsertOAuthProject(workspaceId: string, grantId: string, project: RCProject): Promise<{ conn: Connection; previousGrantId: string | null }> {
  const [before] = await db
    .select({ grantId: schema.connection.grantId })
    .from(schema.connection)
    .where(and(eq(schema.connection.workspaceId, workspaceId), eq(schema.connection.provider, "revenuecat"), eq(schema.connection.externalAccountId, project.id)))
    .limit(1);
  const header = `Bearer ${randomBytes(24).toString("base64url")}`;
  const set = { label: project.name, auth: "oauth" as const, tokenEnc: "", grantId, status: "syncing" as const, statusMessage: null, updatedAt: new Date() };
  const [conn] = await db
    .insert(schema.connection)
    .values({ workspaceId, provider: "revenuecat", externalAccountId: project.id, webhookAuthEnc: encrypt(header, env.encryptionKey), ...set })
    .onConflictDoUpdate({ target: [schema.connection.workspaceId, schema.connection.provider, schema.connection.externalAccountId], set })
    .returning();
  if (!conn) throw new Error("Connection was not created.");
  return { conn, previousGrantId: before?.grantId ?? null };
}

async function linkApps(conn: Connection, project: RCProject, apps: RCApp[]): Promise<void> {
  const sources = await upsertSources(conn, [{ kind: "rc_project", externalId: project.id, name: project.name }, ...apps.map(appSourceKey)]);
  await suggestAppProjects(conn, sources.values());
}

/** Stripe told us the app was uninstalled (account.application.deauthorized): the connection expires, history stays. */
export async function stripeDeauthorized(account: string): Promise<void> {
  const conns = await db
    .select()
    .from(schema.connection)
    .where(and(eq(schema.connection.provider, "stripe"), eq(schema.connection.externalAccountId, account), eq(schema.connection.auth, "oauth")));
  for (const c of conns) {
    await db.update(schema.connection).set({ grantId: null, status: "expired", statusMessage: "Uninstalled in Stripe.", updatedAt: new Date() }).where(eq(schema.connection.id, c.id));
    await revokeIfUnused(c.grantId);
    await audit(c.workspaceId, null, "connection.deauthorized", `connection:${c.id}`, { after: { provider: "stripe", account } });
  }
}
