import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection, Source } from "@/db/schema";
import { ingestEntries, type IngestContext, type IngestResult } from "@/ingest/entries";
import { suggestProjects, upsertSources } from "@/ingest/sources";
import type { EntryDraft, SourceKey } from "@/ingest/types";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { HttpError } from "../http";
import { grantAccessToken } from "../oauth/grants";
import { isForbidden, isUnauthorized, RevenueCatClient } from "./client";
import { customerEventToWebhookEvent, eventToEntry, suggestedProjectName, type RCMapContext } from "./map";
import type { RCApp, RCCustomer, RCCustomerEvent, RCList, RCOverviewMetric, RCProject, RCWebhookIntegration } from "./types";

export type RCScope = { resource: string; ok: boolean };

export type RCKeyCheck =
  | { ok: true; projects: { project: RCProject; apps: RCApp[] }[]; scopes: RCScope[] }
  | { ok: false; reason: "invalid_key" | "missing_scopes" | "unreachable"; scopes: RCScope[] };

/** UF-05: a pasted API v2 key → the projects and apps it can read, and which scopes it has. */
export async function checkRevenueCatKey(key: string, apiBase?: string): Promise<RCKeyCheck> {
  return checkRevenueCatAccess(new RevenueCatClient(key, apiBase));
}

/** The same check for any credential: a key, or an OAuth token (its granted scopes and projects decide). */
export async function checkRevenueCatAccess(client: RevenueCatClient): Promise<RCKeyCheck> {
  const scopes: RCScope[] = [];
  const projects: { project: RCProject; apps: RCApp[] }[] = [];
  try {
    for await (const p of client.list<RCProject>("/projects")) projects.push({ project: p, apps: [] });
    scopes.push({ resource: "Projects", ok: true });
  } catch (e) {
    if (isUnauthorized(e)) return { ok: false, reason: "invalid_key", scopes };
    if (isForbidden(e)) return { ok: false, reason: "missing_scopes", scopes: [{ resource: "Projects", ok: false }] };
    return { ok: false, reason: "unreachable", scopes };
  }
  if (projects.length === 0) return { ok: false, reason: "missing_scopes", scopes: [...scopes, { resource: "Projects", ok: false }] };

  const probe = async (resource: string, run: () => Promise<unknown>) => {
    try {
      await run();
      scopes.push({ resource, ok: true });
      return true;
    } catch (e) {
      if (e instanceof HttpError && (e.status === 403 || e.status === 401)) {
        scopes.push({ resource, ok: false });
        return false;
      }
      throw e;
    }
  };

  const first = projects[0] as { project: RCProject; apps: RCApp[] };
  let appsOk = true;
  for (const entry of projects) {
    try {
      for await (const a of client.list<RCApp>(`/projects/${entry.project.id}/apps`)) entry.apps.push(a);
    } catch (e) {
      if (e instanceof HttpError && (e.status === 403 || e.status === 401)) appsOk = false;
      else throw e;
    }
  }
  scopes.push({ resource: "Apps", ok: appsOk });
  await probe("Customers", () => client.get(`/projects/${first.project.id}/customers`, { limit: 1 }));
  await probe("Metrics", () => client.get(`/projects/${first.project.id}/metrics/overview`));
  await probe("Webhooks", () => client.get(`/projects/${first.project.id}/integrations/webhooks`, { limit: 1 }));

  const required = ["Projects", "Apps", "Customers"];
  if (scopes.some((s) => required.includes(s.resource) && !s.ok)) return { ok: false, reason: "missing_scopes", scopes };
  return { ok: true, projects, scopes };
}

export function rcClientFor(conn: Connection): RevenueCatClient {
  const grantId = conn.grantId;
  if (conn.auth === "oauth" && grantId) return new RevenueCatClient(() => grantAccessToken(grantId));
  return new RevenueCatClient(decrypt(conn.tokenEnc, env.encryptionKey));
}

export function appSourceKey(app: RCApp): SourceKey {
  return {
    kind: "rc_app",
    externalId: app.id,
    name: app.name,
    details: {
      type: app.type,
      bundle_id: app.app_store?.bundle_id ?? app.play_store?.package_name ?? null,
      stripe_account_id: app.stripe?.stripe_account_id ?? null,
    },
  };
}

/** PRJ-1: a project per product, shared by its apps on each store; none for Test Store. */
export async function suggestAppProjects(conn: Connection, sources: Iterable<Source>): Promise<void> {
  const apps = [...sources].filter((s) => s.kind === "rc_app");
  await suggestProjects(conn, apps, (s) => suggestedProjectName(s.name, (s.details as { type?: string } | null)?.type));
}

/** The webhook URL a connection listens on. */
export function webhookUrlFor(connectionId: string): string {
  return `${env.publicWebhookUrl}/api/webhooks/revenuecat/${connectionId}`;
}

export const WEBHOOK_EVENT_TYPES = ["initial_purchase", "renewal", "non_renewing_purchase", "product_change", "cancellation", "refund_reversed", "expiration", "uncancellation", "billing_issue", "subscription_paused", "subscription_extended", "transfer"];

/**
 * Creates the webhook integration through the API when the key may; returns
 * its id, or null when the owner has to paste URL and header by hand.
 */
export async function createRevenueCatWebhook(conn: Connection, authorizationHeader: string): Promise<string | null> {
  const client = rcClientFor(conn);
  try {
    const created = await client.post<RCWebhookIntegration>(`/projects/${conn.externalAccountId}/integrations/webhooks`, {
      name: "Ledger",
      url: webhookUrlFor(conn.id),
      authorization_header: authorizationHeader,
      environment: "production",
      event_types: WEBHOOK_EVENT_TYPES,
    });
    return created.id;
  } catch (e) {
    if (e instanceof HttpError && (e.status === 403 || e.status === 401 || e.status === 422 || e.status === 400)) return null;
    throw e;
  }
}

export async function deleteRevenueCatWebhook(conn: Connection): Promise<void> {
  if (!conn.webhookExternalId) return;
  try {
    await rcClientFor(conn).delete(`/projects/${conn.externalAccountId}/integrations/webhooks/${conn.webhookExternalId}`);
  } catch {
    // Already gone or not permitted; the owner can remove it in the dashboard.
  }
}

async function loadContext(conn: Connection): Promise<IngestContext> {
  const [workspace] = await db.select().from(schema.workspace).where(eq(schema.workspace.id, conn.workspaceId)).limit(1);
  if (!workspace) throw new Error("Workspace not found.");
  return { workspace, connection: conn };
}

async function mapContext(conn: Connection): Promise<RCMapContext> {
  const sources = await db.select().from(schema.source).where(eq(schema.source.connectionId, conn.id));
  const appNames = new Map(sources.filter((s) => s.kind === "rc_app").map((s) => [s.externalId, s.name]));
  return { projectId: conn.externalAccountId, projectName: conn.label, appNames, smallBusinessSince: conn.appleSmallBusinessSince };
}

export type Progress = { step: string; done: number; total: number | null };

/** Where a RevenueCat backfill is: customers page by page (each with its events), then metrics. */
export type RCCursor = { phase: "customers" | "metrics"; next: string | null; done: number };

export type RCBackfillOptions = {
  cursor?: RCCursor | null;
  /** Stop between pages after this instant (ms) and hand back the cursor. Null: run to the end. */
  deadline?: number | null;
  onProgress?: (p: Progress, cursor: RCCursor) => Promise<void> | void;
};

/**
 * UF-06 for RevenueCat: every customer's event history, through the same
 * mapper the webhooks use. Idempotent on event id, so re-runs are safe; the
 * cursor moves a page of customers at a time, so a time limit only pauses it.
 */
export async function backfillRevenueCat(conn: Connection, opts: RCBackfillOptions = {}): Promise<{ done: boolean; cursor: RCCursor; result: IngestResult }> {
  const client = rcClientFor(conn);
  const ctx = await loadContext(conn);
  await refreshApps(conn, client);
  const mctx = await mapContext(conn);
  const cursor: RCCursor = opts.cursor ?? { phase: "customers", next: null, done: 0 };
  const progress = async (p: Progress) => opts.onProgress?.(p, cursor);
  const total: IngestResult = { inserted: 0, updated: 0, skipped: 0, skippedReasons: {} };

  if (cursor.phase === "customers") {
    for (;;) {
      const page = await client.get<RCList<RCCustomer>>(cursor.next ?? `/projects/${conn.externalAccountId}/customers`, cursor.next ? {} : { limit: 100 });
      const batch: EntryDraft[] = [];
      for (const customer of page.items) {
        for await (const item of client.list<RCCustomerEvent>(`/projects/${conn.externalAccountId}/customers/${encodeURIComponent(customer.id)}/events`, {
          environment: "production",
        })) {
          const draft = eventToEntry(customerEventToWebhookEvent(item), mctx);
          if (draft) batch.push(draft);
        }
      }
      if (batch.length > 0) {
        const r = await ingestEntries(ctx, batch);
        total.inserted += r.inserted;
        total.updated += r.updated;
        total.skipped += r.skipped;
        for (const [k, v] of Object.entries(r.skippedReasons)) total.skippedReasons[k] = (total.skippedReasons[k] ?? 0) + v;
      }
      cursor.done += page.items.length;
      cursor.next = page.next_page ?? null;
      await progress({ step: "customers", done: cursor.done, total: null });
      if (!cursor.next) break;
      // Out of time: the next slice starts at the next page. Every slice moves at least a page.
      if (opts.deadline && Date.now() > opts.deadline) return { done: false, cursor, result: total };
    }
    cursor.phase = "metrics";
  }
  await progress({ step: "metrics", done: cursor.done, total: null });
  await refreshMetrics(conn, client);
  return { done: true, cursor, result: total };
}

/** Apps may be added in RevenueCat later; refresh the sources on every sync. */
export async function refreshApps(conn: Connection, client = rcClientFor(conn)): Promise<RCApp[]> {
  const apps: RCApp[] = [];
  for await (const a of client.list<RCApp>(`/projects/${conn.externalAccountId}/apps`)) apps.push(a);
  await upsertSources(conn, [{ kind: "rc_project", externalId: conn.externalAccountId, name: conn.label }, ...apps.map(appSourceKey)]);
  return apps;
}

/** Overview metrics (MRR, active subscriptions, …) kept on the connection for the cards. */
export async function refreshMetrics(conn: Connection, client = rcClientFor(conn)): Promise<void> {
  try {
    const data = await client.get<{ metrics: RCOverviewMetric[]; currency: string }>(`/projects/${conn.externalAccountId}/metrics/overview`);
    const metrics: Record<string, unknown> = { currency: data.currency, fetchedAt: new Date().toISOString() };
    for (const m of data.metrics ?? []) metrics[m.id] = { value: m.value, unit: m.unit, period: m.period, name: m.name };
    await db.update(schema.connection).set({ metrics, updatedAt: new Date() }).where(eq(schema.connection.id, conn.id));
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 403)) throw e;
  }
}

/** CON-7 for RevenueCat: apps and metrics. Events arrive by webhook; a backfill re-run fills any gap. */
export async function reconcileRevenueCat(conn: Connection): Promise<void> {
  const client = rcClientFor(conn);
  await refreshApps(conn, client);
  await refreshMetrics(conn, client);
}

/** One webhook event, verified upstream, into the ledger. */
export async function ingestRevenueCatEvent(conn: Connection, event: Parameters<typeof eventToEntry>[0]): Promise<IngestResult> {
  const ctx = await loadContext(conn);
  const draft = eventToEntry(event, await mapContext(conn));
  if (!draft) return { inserted: 0, updated: 0, skipped: 1, skippedReasons: { no_money: 1 } };
  return ingestEntries(ctx, [draft]);
}
