import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { after, type NextRequest } from "next/server";
import { db, schema } from "@/db";
import { CRON_JOBS, runCronJob, type CronJob } from "@/jobs/run";
import { env } from "@/lib/env";

export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function authorized(header: string | null): boolean {
  if (!env.cronSecret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${env.cronSecret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * GET /api/jobs/run?job=… — the hourly jobs for a cron (Vercel Cron sends the
 * bearer secret), and `job=backfill&run=…` for a backfill's next slice.
 * Off without CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  if (!env.cronSecret) return new Response(null, { status: 404 });
  if (!authorized(req.headers.get("authorization"))) return new Response(null, { status: 401 });
  const asked = req.nextUrl.searchParams.get("job");

  if (asked === "backfill") {
    const runId = req.nextUrl.searchParams.get("run") ?? "";
    if (!UUID.test(runId)) return new Response(null, { status: 400 });
    const [run] = await db.select({ connectionId: schema.syncRun.connectionId }).from(schema.syncRun).where(eq(schema.syncRun.id, runId)).limit(1);
    if (!run) return new Response(null, { status: 404 });
    after(async () => {
      const { runJobNow } = await import("@/jobs/dispatch");
      await runJobNow("backfill", { connectionId: run.connectionId, syncRunId: runId });
    });
    return Response.json({ queued: runId }, { status: 202, headers: { "cache-control": "no-store" } });
  }

  if (asked !== null && !(CRON_JOBS as readonly string[]).includes(asked)) return new Response(null, { status: 400 });
  const jobs: CronJob[] = asked ? [asked as CronJob] : [...CRON_JOBS];
  const ran: Record<string, number> = {};
  for (const job of jobs) ran[job] = await runCronJob(job);
  return Response.json({ ran }, { headers: { "cache-control": "no-store" } });
}
