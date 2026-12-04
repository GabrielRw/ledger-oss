import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection } from "@/db/schema";
import { suggestProjects, upsertSources } from "@/ingest/sources";
import { decrypt, encrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { enqueue, QUEUES } from "@/jobs/queue";
import { isLive } from "./live";
import { revokeGrant } from "./oauth/grants";
import { appSourceKey, checkRevenueCatKey, createRevenueCatWebhook, deleteRevenueCatWebhook, suggestAppProjects, type RCKeyCheck } from "./revenuecat/sync";
import { checkStripeKey, type KeyCheck } from "./stripe/scopes";

export type ConnectResult =
  | { ok: true; connectionIds: string[] }
  | { ok: false; reason: "invalid_key" | "missing_scopes" | "unreachable"; scopes: { resource: string; ok: boolean }[] };

async function audit(workspaceId: string, actorUserId: string | null, action: string, target: string, after?: Record<string, unknown>) {
  await db.insert(schema.auditLog).values({ workspaceId, actorUserId, action, target, after: after ?? null });
}

/** UF-03: a restricted key → a Stripe connection, its account source, a suggested project, a backfill. */
export async function connectStripeWithKey(workspaceId: string, actorUserId: string, key: string): Promise<ConnectResult & { check?: KeyCheck }> {
  const check = await checkStripeKey(key.trim());
  if (!check.ok) return { ok: false, reason: check.reason, scopes: check.scopes, check };

  const [conn] = await db
    .insert(schema.connection)
    .values({
      workspaceId,
      provider: "stripe",
      externalAccountId: check.accountId,
      label: check.accountName,
      auth: "key",
      tokenEnc: encrypt(key.trim(), env.encryptionKey),
      status: "syncing",
      livemode: check.livemode,
    })
    .onConflictDoUpdate({
      target: [schema.connection.workspaceId, schema.connection.provider, schema.connection.externalAccountId],
      set: {
        auth: "key",
        tokenEnc: encrypt(key.trim(), env.encryptionKey),
        grantId: null,
        label: check.accountName,
        status: "syncing",
        statusMessage: null,
        livemode: check.livemode,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!conn) throw new Error("Connection was not created.");
  await forgetUnusedGrants(workspaceId);

  const sources = await upsertSources(conn, [{ kind: "stripe_account", externalId: conn.externalAccountId, name: conn.label }]);
  await suggestProjects(conn, [...sources.values()]);
  await audit(workspaceId, actorUserId, "connection.connect", `connection:${conn.id}`, { provider: "stripe", account: conn.externalAccountId });
  await startBackfill(conn.id);
  return { ok: true, connectionIds: [conn.id], check };
}

/** UF-05: an API v2 key → one connection per RevenueCat project, apps as sources and suggested projects, a webhook, a backfill. */
export async function connectRevenueCatWithKey(workspaceId: string, actorUserId: string, key: string): Promise<ConnectResult & { check?: RCKeyCheck; webhookCreated?: boolean }> {
  const check = await checkRevenueCatKey(key.trim());
  if (!check.ok) return { ok: false, reason: check.reason, scopes: check.scopes, check };

  const ids: string[] = [];
  let webhookCreated = true;
  for (const { project, apps } of check.projects) {
    const authToken = `Bearer ${randomBytes(24).toString("base64url")}`;
    const [conn] = await db
      .insert(schema.connection)
      .values({
        workspaceId,
        provider: "revenuecat",
        externalAccountId: project.id,
        label: project.name,
        auth: "key",
        tokenEnc: encrypt(key.trim(), env.encryptionKey),
        webhookAuthEnc: encrypt(authToken, env.encryptionKey),
        status: "syncing",
      })
      .onConflictDoUpdate({
        target: [schema.connection.workspaceId, schema.connection.provider, schema.connection.externalAccountId],
        set: { auth: "key", tokenEnc: encrypt(key.trim(), env.encryptionKey), grantId: null, label: project.name, status: "syncing", statusMessage: null, updatedAt: new Date() },
      })
      .returning();
    if (!conn) continue;
    ids.push(conn.id);

    const sources = await upsertSources(conn, [{ kind: "rc_project", externalId: project.id, name: project.name }, ...apps.map(appSourceKey)]);
    await suggestAppProjects(conn, sources.values());

    if (!conn.webhookExternalId) {
      const header = decrypt(conn.webhookAuthEnc ?? encrypt(authToken, env.encryptionKey), env.encryptionKey);
      const webhookId = await createRevenueCatWebhook(conn, header);
      if (webhookId) await db.update(schema.connection).set({ webhookExternalId: webhookId }).where(eq(schema.connection.id, conn.id));
      else webhookCreated = false;
    }
    await audit(workspaceId, actorUserId, "connection.connect", `connection:${conn.id}`, { provider: "revenuecat", project: project.id });
    await startBackfill(conn.id);
  }
  await forgetUnusedGrants(workspaceId);
  return { ok: true, connectionIds: ids, check, webhookCreated };
}

/** UF-08: a fresh key for an existing connection, then a backfill to fill any gap. */
export async function reconnectWithKey(connectionId: string, workspaceId: string, actorUserId: string, key: string): Promise<ConnectResult> {
  const conn = await getConnection(connectionId, workspaceId);
  if (conn.provider === "stripe") {
    const check = await checkStripeKey(key.trim());
    if (!check.ok) return { ok: false, reason: check.reason, scopes: check.scopes };
  } else {
    const check = await checkRevenueCatKey(key.trim());
    if (!check.ok) return { ok: false, reason: check.reason, scopes: check.scopes };
    if (!check.projects.some((p) => p.project.id === conn.externalAccountId)) {
      return { ok: false, reason: "missing_scopes", scopes: [{ resource: conn.label, ok: false }] };
    }
  }
  await db
    .update(schema.connection)
    .set({ auth: "key", tokenEnc: encrypt(key.trim(), env.encryptionKey), grantId: null, status: "syncing", statusMessage: null, updatedAt: new Date() })
    .where(eq(schema.connection.id, connectionId));
  await forgetGrant(conn.grantId);
  await audit(workspaceId, actorUserId, "connection.reconnect", `connection:${connectionId}`);
  await startBackfill(connectionId);
  return { ok: true, connectionIds: [connectionId] };
}

/** UF-08: the key or OAuth grant is forgotten and the webhook removed; entries and projects stay. */
export async function disconnect(connectionId: string, workspaceId: string, actorUserId: string): Promise<void> {
  const conn = await getConnection(connectionId, workspaceId);
  if (conn.provider === "revenuecat" && isLive(conn)) await deleteRevenueCatWebhook(conn);
  await db
    .update(schema.connection)
    .set({ tokenEnc: "", grantId: null, webhookSecretEnc: null, webhookExternalId: null, status: "expired", statusMessage: null, updatedAt: new Date() })
    .where(eq(schema.connection.id, connectionId));
  await forgetGrant(conn.grantId);
  await audit(workspaceId, actorUserId, "connection.disconnect", `connection:${connectionId}`);
}

/**
 * Wipe grants nothing uses: after a key replaced OAuth somewhere, and hourly
 * for consents whose projects were never picked. A grant younger than 15
 * minutes may still be waiting for its pick, so it stays.
 */
export async function forgetUnusedGrants(workspaceId: string | null = null): Promise<void> {
  const grants = await db
    .select({ id: schema.oauthGrant.id })
    .from(schema.oauthGrant)
    .where(and(workspaceId ? eq(schema.oauthGrant.workspaceId, workspaceId) : undefined, isNull(schema.oauthGrant.revokedAt), lt(schema.oauthGrant.createdAt, new Date(Date.now() - 15 * 60_000))));
  for (const g of grants) await forgetGrant(g.id);
}

/** An OAuth grant no connection uses any more: its tokens are wiped (SPEC.md → Security). */
async function forgetGrant(grantId: string | null): Promise<void> {
  if (!grantId) return;
  const [used] = await db.select({ id: schema.connection.id }).from(schema.connection).where(eq(schema.connection.grantId, grantId)).limit(1);
  if (!used) await revokeGrant(grantId);
}

/** Stripe signing secret for this connection (dashboard-created endpoint). */
export async function setStripeWebhookSecret(connectionId: string, workspaceId: string, secret: string): Promise<void> {
  await getConnection(connectionId, workspaceId);
  await db
    .update(schema.connection)
    .set({ webhookSecretEnc: secret.trim() ? encrypt(secret.trim(), env.encryptionKey) : null, updatedAt: new Date() })
    .where(eq(schema.connection.id, connectionId));
}

/**
 * RevenueCat: the day Apple's Small Business Program took effect, or null.
 * Sales already stored are recomputed by a quiet re-read of the history.
 */
export async function setAppleSmallBusinessSince(connectionId: string, workspaceId: string, since: string | null): Promise<void> {
  const conn = await getConnection(connectionId, workspaceId);
  if (conn.provider !== "revenuecat" || conn.appleSmallBusinessSince === since) return;
  await db.update(schema.connection).set({ appleSmallBusinessSince: since, updatedAt: new Date() }).where(eq(schema.connection.id, connectionId));
  await startBackfill(connectionId, { catchUp: true });
}

export async function getConnection(connectionId: string, workspaceId: string): Promise<Connection> {
  const [conn] = await db
    .select()
    .from(schema.connection)
    .where(and(eq(schema.connection.id, connectionId), eq(schema.connection.workspaceId, workspaceId)))
    .limit(1);
  if (!conn) throw new Error("Connection not found.");
  return conn;
}

/**
 * RevenueCat's hourly sync refreshes apps and MRR only; new sales come by
 * webhook, which needs a public URL (none locally, and webhooks can be
 * missed). So every CATCH_UP_HOURS the whole history is read again, as at
 * connection: idempotent on event id, so nothing counts twice.
 */
export const CATCH_UP_HOURS = 6;

export async function catchUpRevenueCat(connectionId: string, now = new Date()): Promise<boolean> {
  const runs = await db
    .select({ status: schema.syncRun.status, finishedAt: schema.syncRun.finishedAt })
    .from(schema.syncRun)
    .where(and(eq(schema.syncRun.connectionId, connectionId), eq(schema.syncRun.kind, "backfill")))
    .orderBy(desc(schema.syncRun.createdAt))
    .limit(5);
  if (runs.some((r) => r.status === "queued" || r.status === "running")) return false;
  const last = runs.find((r) => r.status === "done")?.finishedAt ?? null;
  if (last && now.getTime() - last.getTime() < CATCH_UP_HOURS * 3_600_000) return false;
  await startBackfill(connectionId, { catchUp: true });
  return true;
}

/** Whether a connection has finished a backfill before: a later one is a quiet catch-up, not "Syncing". */
export async function hasBackfilled(connectionId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.syncRun.id })
    .from(schema.syncRun)
    .where(and(eq(schema.syncRun.connectionId, connectionId), eq(schema.syncRun.kind, "backfill"), inArray(schema.syncRun.status, ["done"])))
    .limit(1);
  return row !== undefined;
}

export async function startBackfill(connectionId: string, { catchUp = false }: { catchUp?: boolean } = {}): Promise<string> {
  const [run] = await db.insert(schema.syncRun).values({ connectionId, kind: "backfill", status: "queued" }).returning({ id: schema.syncRun.id });
  if (!run) throw new Error("Sync run was not created.");
  // Someone is waiting on a first backfill (UF-06); a catch-up can wait its turn.
  await enqueue(QUEUES.backfill, { connectionId, syncRunId: run.id }, { singletonKey: `backfill:${connectionId}`, priority: catchUp ? 0 : 10 });
  return run.id;
}
