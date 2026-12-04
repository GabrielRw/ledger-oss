import { after } from "next/server";
import { env } from "@/lib/env";

/**
 * Jobs without workers (serverless, RUN_JOBS=false): a job runs after the
 * response, inside the same invocation's time limit. A backfill that needs
 * longer runs in slices; each slice asks /api/jobs/run for the next one, and
 * the cron picks up any chain that broke.
 */

/** How long one slice may run: under the function's limit (maxDuration 300 s). */
export const SLICE_MS = Number(process.env.JOB_SLICE_SECONDS ?? 240) * 1000;

export function runAfterResponse(name: string, data: object): void {
  const work = async () => {
    const { runJobNow } = await import("./dispatch");
    await runJobNow(name, data);
  };
  try {
    after(work);
  } catch {
    // Outside a request (a script): just run it.
    void work().catch((e: unknown) => console.error(`[jobs] ${name} failed:`, e instanceof Error ? e.message : e));
  }
}

/** The next slice of a backfill, in a fresh invocation. Needs CRON_SECRET; without it the cron resumes the run. */
export async function continueBackfill(syncRunId: string): Promise<void> {
  if (!env.cronSecret) return;
  try {
    await fetch(`${env.appUrl.replace(/\/$/, "")}/api/jobs/run?job=backfill&run=${syncRunId}`, {
      headers: { authorization: `Bearer ${env.cronSecret}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.error("[jobs] could not chain the backfill:", e instanceof Error ? e.message : e);
  }
}
