import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { env } from "@/lib/env";
import * as schema from "./schema";

/**
 * One connection pool per process. In development Next.js re-evaluates
 * modules on hot reload, so the client is kept on `globalThis` to avoid
 * leaking connections.
 */
const globalForDb = globalThis as unknown as { __ledgerSql?: ReturnType<typeof postgres> };

const sql =
  globalForDb.__ledgerSql ??
  postgres(env.databaseUrl, {
    // Serverless (no workers): each instance keeps few connections; Neon's pooler multiplexes them.
    max: !env.runJobs ? 3 : env.isProduction ? 10 : 5,
    prepare: false, // works with transaction poolers (Neon, Supabase) when deployed
  });

if (!env.isProduction) globalForDb.__ledgerSql = sql;

export const db = drizzle(sql, { schema });
export type Db = typeof db;
export { schema };
