import { and, eq, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { closedMonths, lockedBefore } from "@/split/locks";
import { effectiveAt } from "./basis";

/**
 * Changing the basis (PLT-6, or micro mode on and off) moves entries between
 * months, and closed months never change (SPEC.md → Money logic). So before
 * the switch, an entry that counted in a closed month is pinned there, and
 * one the new basis would put in a closed month counts in the first open
 * month instead, as an Adjustment from the month it belongs to (UF-27).
 */

export type Basis = Pick<Workspace, "revenueBasis" | "stripeReceived">;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Pins what the switch from `from` to `to` would move across the closed months. Returns how many entries. */
export async function pinForBasis(tx: Tx, workspace: Workspace, from: Basis, to: Basis): Promise<number> {
  if (from.revenueBasis === to.revenueBasis && from.stripeReceived === to.stripeReceived) return 0;
  const locked = await lockedBefore(workspace);
  if (!locked) return 0;
  const edge = sql`${locked.toISOString()}::timestamptz`;
  const before = effectiveAt(from);
  const after = effectiveAt(to);
  const rows = await tx
    .update(schema.entry)
    .set({
      countsAt: sql`case when ${before} < ${edge} then ${before} else ${edge} end`,
      adjustedFrom: sql`case when ${before} < ${edge} then null else to_char((${after}) at time zone ${workspace.timezone}, 'YYYY-MM') end`,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.entry.workspaceId, workspace.id), isNull(schema.entry.countsAt), or(sql`${before} < ${edge}`, sql`${after} < ${edge}`)))
    .returning({ id: schema.entry.id });
  return rows.length;
}

/**
 * What can still change (PLT-6). The base currency, once money is in it: every
 * amount was converted to it on its own day. The timezone, once a month is
 * closed: it draws the month lines, and closed months never change.
 */
export async function workspaceLocks(workspaceId: string): Promise<{ currency: boolean; timezone: boolean }> {
  const [money, closed] = await Promise.all([
    db.execute<{ any: boolean }>(sql`select (
      exists (select 1 from ${schema.entry} where ${schema.entry.workspaceId} = ${workspaceId})
      or exists (select 1 from ${schema.expense} where ${schema.expense.workspaceId} = ${workspaceId})
      or exists (select 1 from ${schema.payout} where ${schema.payout.workspaceId} = ${workspaceId})
    ) as "any"`),
    closedMonths(workspaceId),
  ]);
  return { currency: Boolean(money[0]?.any), timezone: closed.size > 0 };
}
