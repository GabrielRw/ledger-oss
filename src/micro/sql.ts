import { sql, type SQL } from "drizzle-orm";
import { schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { effectiveAt, receivedAmount } from "@/lib/basis";
import { CONTRIBUTION_SCALE } from "@/lib/metrics";
import { ACTIVITIES, totalRate, type RateRow } from "./rates";
import type { Micro } from "./store";

/**
 * Contributions in SQL (micro mode): each entry's received amount times the
 * rate in force for its activity on the day it counts, as an exact numeric
 * (Postgres numeric is decimal, never float), summed per group. Activity
 * comes from the entry's project, else the workspace default, so every query
 * using these left-joins `project`.
 */

/** Days a rate can change on: every valid-from, and the day after ACRE ends. Latest first. */
function breakpoints(rows: readonly RateRow[], acreUntil: string | null): string[] {
  const days = new Set(rows.map((r) => r.validFrom));
  if (acreUntil) {
    const d = new Date(`${acreUntil}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    days.add(d.toISOString().slice(0, 10));
  }
  return [...days].sort().reverse();
}

/** The rate (a fraction: 0.263) for the entry's activity on its counting day. */
export function rateOfEntry(workspace: Workspace, micro: Micro): SQL {
  const day = sql`((${effectiveAt(workspace)}) at time zone ${workspace.timezone})::date`;
  const activity = sql`coalesce(${schema.project.activity}, ${workspace.activity})`;
  const arms: SQL[] = [];
  const points = breakpoints(micro.rows, micro.options.acreUntil);
  for (const a of ACTIVITIES) {
    for (const from of points) {
      const pct = totalRate(micro.rows, a, from, micro.options);
      arms.push(sql`when ${activity} = ${a} and ${day} >= ${from}::date then ${pct.toFixed(6)}::numeric / 100`);
    }
  }
  if (arms.length === 0) return sql`0::numeric`;
  return sql`(case ${sql.join(arms, sql` `)} else 0::numeric end)`;
}

export function receivedSum(workspace: Workspace): SQL<string> {
  return sql<string>`coalesce(sum(${receivedAmount(workspace)}), 0)`;
}

/** Σ received × rate, rounded once per group to minor units (half away from zero, as Postgres rounds numeric). */
export function contributionsSum(workspace: Workspace, micro: Micro): SQL<string> {
  return sql<string>`coalesce(round(sum((${receivedAmount(workspace)})::numeric * ${rateOfEntry(workspace, micro)})), 0)::bigint`;
}

/** Σ received × rate, exact, in CONTRIBUTION_SCALE units (metrics.ts), for figures that are summed again before showing. */
export function contributionsScaledSum(workspace: Workspace, micro: Micro): SQL<string> {
  return sql<string>`coalesce(round(sum((${receivedAmount(workspace)})::numeric * ${rateOfEntry(workspace, micro)}) * ${CONTRIBUTION_SCALE.toString()}::numeric), 0)::bigint`;
}
