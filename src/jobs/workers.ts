import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection } from "@/db/schema";
import { postAllDue } from "@/expenses/recurring";
import { backdateProjectStarts } from "@/ingest/sources";
import { HttpError } from "@/integrations/http";
import { catchUpRevenueCat, forgetUnusedGrants, hasBackfilled } from "@/integrations/connections";
import { isLive, liveConnection } from "@/integrations/live";
import { runMicroAlerts } from "@/micro/alerts";
import { runNotices } from "@/notify/notices";
import { backfillRevenueCat, reconcileRevenueCat, type RCCursor } from "@/integrations/revenuecat/sync";
import { backfillStripe, reconcileStripe, syncStripeInvoice, syncStripeObject, type StripeCursor } from "@/integrations/stripe/sync";
import { getBoss, QUEUES, type BackfillJob, type ReconcileJob, type StripeSyncJob } from "./queue";

/**
 * Job handlers. Each one loads the connection, does the provider work and
 * records the outcome on the connection (status, last sync) and the sync run.
 */

async function loadConnection(id: string): Promise<Connection | null> {
  const [conn] = await db.select().from(schema.connection).where(eq(schema.connection.id, id)).limit(1);
  return conn && isLive(conn) ? conn : null;
}

function failureStatus(e: unknown): { status: "error" | "expired"; message: string } {
  if (e instanceof HttpError && e.status === 401) return { status: "expired", message: "Key rejected." };
  return { status: "error", message: e instanceof Error ? e.message.slice(0, 200) : "Sync failed." };
}

async function markSynced(conn: Connection): Promise<void> {
  await db
    .update(schema.connection)
    .set({ status: "connected", statusMessage: null, lastSyncedAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.connection.id, conn.id));
}

async function markFailed(conn: Connection, e: unknown): Promise<void> {
  const f = failureStatus(e);
  await db
    .update(schema.connection)
    .set({ status: f.status, statusMessage: f.message, updatedAt: new Date() })
    .where(eq(schema.connection.id, conn.id));
}

/**
 * UF-06: one backfill run. With a `deadline` (serverless) it stops between
 * pages once the time is up and keeps its cursor: "more" means call again.
 * Without one (the worker) it runs to the end.
 */
export async function runBackfill(job: BackfillJob, deadline: number | null = null): Promise<"done" | "more"> {
  const conn = await loadConnection(job.connectionId);
  const [run] = await db.select().from(schema.syncRun).where(eq(schema.syncRun.id, job.syncRunId)).limit(1);
  if (!conn || !run || run.status === "done" || run.status === "failed") return "done";
  const beat = { heartbeatAt: new Date() };
  await db.update(schema.syncRun).set({ status: "running", startedAt: run.startedAt ?? new Date(), ...beat }).where(eq(schema.syncRun.id, run.id));
  // The first backfill shows as Syncing; a catch-up after it runs quietly, the connection stays Connected.
  if (!(await hasBackfilled(conn.id))) await db.update(schema.connection).set({ status: "syncing", statusMessage: null }).where(eq(schema.connection.id, conn.id));
  const save = async (p: { step: string; done: number; total: number | null }, cursor: object) => {
    await db
      .update(schema.syncRun)
      .set({ progress: p, cursor: cursor as Record<string, unknown>, status: "running", heartbeatAt: new Date() })
      .where(eq(schema.syncRun.id, run.id));
  };
  try {
    const slice =
      conn.provider === "stripe"
        ? await backfillStripe(conn, { months: 12, cursor: (run.cursor as StripeCursor | null) ?? null, deadline, onProgress: save })
        : await backfillRevenueCat(conn, { cursor: (run.cursor as RCCursor | null) ?? null, deadline, onProgress: save });
    if (!slice.done) return "more"; // the cursor was saved with the last page
    await db
      .update(schema.syncRun)
      .set({ status: "done", finishedAt: new Date(), cursor: slice.cursor as unknown as Record<string, unknown>, progress: { step: "done", done: slice.cursor.done, total: slice.cursor.done } })
      .where(eq(schema.syncRun.id, run.id));
    await markSynced(conn);
    await backdateProjectStarts(conn.workspaceId);
    return "done";
  } catch (e) {
    await db
      .update(schema.syncRun)
      .set({ status: "failed", finishedAt: new Date(), error: e instanceof Error ? e.message.slice(0, 500) : String(e) })
      .where(eq(schema.syncRun.id, run.id));
    await markFailed(conn, e);
    throw e;
  }
}

export async function runReconcile(job: ReconcileJob): Promise<void> {
  const conn = await loadConnection(job.connectionId);
  if (!conn || conn.status === "expired") return;
  try {
    if (conn.provider === "stripe") await reconcileStripe(conn);
    else {
      await reconcileRevenueCat(conn);
      await catchUpRevenueCat(conn.id);
    }
    await markSynced(conn);
  } catch (e) {
    await markFailed(conn, e);
    throw e;
  }
}

export async function runReconcileAll(): Promise<void> {
  await forgetUnusedGrants(); // consents whose projects were never picked
  const boss = await getBoss();
  const conns = await db
    .select({ id: schema.connection.id })
    .from(schema.connection)
    .where(and(liveConnection(), inArray(schema.connection.status, ["connected", "error"])));
  for (const c of conns) await boss.send(QUEUES.reconcile, { connectionId: c.id }, { singletonKey: `reconcile:${c.id}` });
}

export async function runStripeSync(job: StripeSyncJob): Promise<void> {
  const conn = await loadConnection(job.connectionId);
  if (!conn) return;
  try {
    if ("invoiceId" in job) await syncStripeInvoice(conn, job.invoiceId);
    else await syncStripeObject(conn, job.objectId);
    await markSynced(conn);
  } catch (e) {
    await markFailed(conn, e);
    throw e;
  }
}

/** Recurring expenses whose date has come, in every workspace (UF-23). */
export async function runPostRecurring(): Promise<void> {
  const posted = await postAllDue();
  if (posted > 0) console.info(`[jobs] posted ${posted} recurring expenses`);
}

/** Threshold alerts and declaration reminders for micro-entreprise workspaces (UF-41, UF-42). */
export async function runMicroAlertsJob(): Promise<void> {
  const sent = await runMicroAlerts();
  if (sent > 0) console.info(`[jobs] sent ${sent} micro alerts`);
}

/** Sync errors, months ready to close and payouts due, by email (UF-37). */
export async function runNoticesJob(): Promise<void> {
  const sent = await runNotices();
  if (sent > 0) console.info(`[jobs] sent ${sent} notices`);
}

/** Registers the workers and the hourly schedules (reconcile, recurring expenses, micro alerts, notices). Called once per server process. */
export async function startWorkers(): Promise<void> {
  const boss = await getBoss();
  const opts = { pollingIntervalSeconds: 2 };
  await boss.work<BackfillJob>(QUEUES.backfill, opts, async (jobs) => {
    for (const job of jobs) await runBackfill(job.data);
  });
  await boss.work<ReconcileJob>(QUEUES.reconcile, opts, async (jobs) => {
    for (const job of jobs) await runReconcile(job.data);
  });
  await boss.work<StripeSyncJob>(QUEUES.stripeSync, opts, async (jobs) => {
    for (const job of jobs) await runStripeSync(job.data);
  });
  await boss.work(QUEUES.reconcileAll, opts, async () => {
    await runReconcileAll();
  });
  await boss.work(QUEUES.postRecurring, opts, async () => {
    await runPostRecurring();
  });
  await boss.work(QUEUES.microAlerts, opts, async () => {
    await runMicroAlertsJob();
  });
  await boss.work(QUEUES.notify, opts, async () => {
    await runNoticesJob();
  });
  await boss.schedule(QUEUES.reconcileAll, "0 * * * *", {}, {});
  await boss.schedule(QUEUES.postRecurring, "5 * * * *", {}, {});
  await boss.schedule(QUEUES.microAlerts, "10 * * * *", {}, {});
  await boss.schedule(QUEUES.notify, "15 * * * *", {}, {});
}
