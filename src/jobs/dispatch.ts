import { continueBackfill, SLICE_MS } from "./inline";
import { QUEUES, type BackfillJob, type ReconcileJob, type StripeSyncJob } from "./queue";
import { runBackfill, runMicroAlertsJob, runNoticesJob, runPostRecurring, runReconcile, runStripeSync } from "./workers";

/** One job, now, in this process: what a worker would do with it, a backfill one slice at a time. */
export async function runJobNow(name: string, data: object): Promise<void> {
  try {
    switch (name) {
      case QUEUES.backfill: {
        const job = data as BackfillJob;
        if ((await runBackfill(job, Date.now() + SLICE_MS)) === "more") await continueBackfill(job.syncRunId);
        return;
      }
      case QUEUES.reconcile:
        return await runReconcile(data as ReconcileJob);
      case QUEUES.stripeSync:
        return await runStripeSync(data as StripeSyncJob);
      case QUEUES.postRecurring:
        return await runPostRecurring();
      case QUEUES.microAlerts:
        return await runMicroAlertsJob();
      case QUEUES.notify:
        return await runNoticesJob();
      default:
        console.error(`[jobs] no inline runner for ${name}`);
    }
  } catch (e) {
    console.error(`[jobs] ${name} failed:`, e instanceof Error ? e.message : e);
  }
}
