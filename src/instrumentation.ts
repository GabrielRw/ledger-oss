/**
 * Next.js calls `register` once when the server starts. Background jobs
 * (backfill, hourly reconcile, webhook follow-ups) run inside this process
 * locally; set RUN_JOBS=false to keep a process job-free (e.g. serverless),
 * and call /api/jobs/run from a cron instead (Milestone 7).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { env } = await import("./lib/env");
  if (!env.runJobs) return;
  const { startWorkers } = await import("./jobs/workers");
  try {
    await startWorkers();
  } catch (e) {
    console.error("[jobs] could not start:", e instanceof Error ? e.message : e);
  }
}
