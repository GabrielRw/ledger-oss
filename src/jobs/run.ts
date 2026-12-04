import { and, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { postAllDue } from "@/expenses/recurring";
import { forgetUnusedGrants } from "@/integrations/connections";
import { liveConnection } from "@/integrations/live";
import { env } from "@/lib/env";
import { runMicroAlerts } from "@/micro/alerts";
import { runNotices } from "@/notify/notices";
import { continueBackfill } from "./inline";
import { runReconcile } from "./workers";

/**
 * The hourly jobs, run once and in order, for a cron that calls
 * /api/jobs/run (serverless deployments run no workers; SPEC.md → Stack).
 */

export const CRON_JOBS = ["resume-backfills", "reconcile-all", "post-recurring", "micro-alerts", "notify", "forget-grants"] as const;
export type CronJob = (typeof CRON_JOBS)[number];

/** Backfills whose slice chain broke (no sign of life for 10 minutes) get their next slice. Workers resume their own. */
async function resumeBackfills(): Promise<number> {
  if (env.runJobs) return 0;
  const stale = new Date(Date.now() - 10 * 60_000);
  const runs = await db
    .select({ id: schema.syncRun.id })
    .from(schema.syncRun)
    .where(
      and(
        eq(schema.syncRun.kind, "backfill"),
        inArray(schema.syncRun.status, ["queued", "running"]),
        or(lt(schema.syncRun.heartbeatAt, stale), and(isNull(schema.syncRun.heartbeatAt), lt(schema.syncRun.createdAt, stale))),
      ),
    );
  for (const r of runs) await continueBackfill(r.id);
  return runs.length;
}

export async function runCronJob(job: CronJob): Promise<number> {
  if (job === "resume-backfills") return resumeBackfills();
  if (job === "post-recurring") return postAllDue();
  if (job === "micro-alerts") return runMicroAlerts();
  if (job === "notify") return runNotices();
  if (job === "forget-grants") {
    await forgetUnusedGrants();
    return 0;
  }
  const conns = await db
    .select({ id: schema.connection.id })
    .from(schema.connection)
    .where(and(liveConnection(), inArray(schema.connection.status, ["connected", "error"])));
  let done = 0;
  for (const c of conns) {
    try {
      await runReconcile({ connectionId: c.id });
      done++;
    } catch (e) {
      console.error("[jobs] reconcile failed:", e instanceof Error ? e.message : e);
    }
  }
  return done;
}
