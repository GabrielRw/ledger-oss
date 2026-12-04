import { PgBoss } from "pg-boss";
import { env } from "@/lib/env";

/**
 * pg-boss on the app's Postgres (SPEC.md → Stack → Jobs). One instance per
 * process, kept on globalThis so dev reloads don't open a second one.
 */

export const QUEUES = {
  backfill: "backfill",
  reconcile: "reconcile",
  reconcileAll: "reconcile-all",
  stripeSync: "stripe-sync",
  postRecurring: "post-recurring",
  microAlerts: "micro-alerts",
  notify: "notify",
} as const;

export type BackfillJob = { connectionId: string; syncRunId: string };
export type ReconcileJob = { connectionId: string };
export type StripeSyncJob = { connectionId: string } & ({ objectId: string } | { invoiceId: string });

type Global = typeof globalThis & { __ledgerBoss?: Promise<PgBoss> };

export async function getBoss(): Promise<PgBoss> {
  const g = globalThis as Global;
  if (!g.__ledgerBoss) {
    g.__ledgerBoss = (async () => {
      const boss = new PgBoss({ connectionString: env.databaseUrl, schema: "pgboss" });
      boss.on("error", (e: unknown) => console.error("[jobs]", e instanceof Error ? e.message : e));
      await boss.start();
      for (const name of Object.values(QUEUES)) {
        await boss.createQueue(name, { retryLimit: 3, retryDelay: 30, retryBackoff: true, expireInSeconds: 60 * 60 }).catch(() => {});
      }
      return boss;
    })();
  }
  return g.__ledgerBoss;
}

/** `priority`: higher runs first (pg-boss), so a new connection's first backfill never waits behind catch-ups. */
export async function enqueue(name: string, data: object, opts: { singletonKey?: string; startAfter?: number; priority?: number } = {}): Promise<string | null> {
  if (!env.runJobs) {
    // No workers here (serverless): the job runs after this response instead.
    const { runAfterResponse } = await import("./inline");
    runAfterResponse(name, data);
    return null;
  }
  const boss = await getBoss();
  return boss.send(name, data, {
    ...(opts.singletonKey ? { singletonKey: opts.singletonKey } : {}),
    ...(opts.startAfter ? { startAfter: opts.startAfter } : {}),
    ...(opts.priority ? { priority: opts.priority } : {}),
  });
}
