import { sql } from "drizzle-orm";
import { db } from "@/db";
import { oauthConfigured } from "@/integrations/oauth/providers";
import { env } from "@/lib/env";

/** GET /api/health — for checking a deployment: the database answers, how jobs run, which OAuth is set up. No secrets. */
export async function GET() {
  let database = false;
  try {
    await db.execute(sql`select 1`);
    database = true;
  } catch {
    database = false;
  }
  return Response.json(
    {
      ok: database,
      database,
      jobs: env.runJobs ? "workers" : "inline",
      cron: Boolean(env.cronSecret),
      oauth: { stripe: oauthConfigured("stripe"), revenuecat: oauthConfigured("revenuecat") },
    },
    { status: database ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
