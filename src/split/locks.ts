import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { addMonths, compareMonths, type MonthKey } from "@/engine";
import { locksOf, monthStart, type Locks } from "./months";

/**
 * Closed months never change (SPEC.md → Money logic). Months close in order,
 * so the closed ones form a run from the first month; whatever arrives for
 * one of them counts in the next open month instead (UF-27).
 */

export async function closedMonths(workspaceId: string): Promise<Set<MonthKey>> {
  const rows = await db
    .select({ month: schema.monthClose.month })
    .from(schema.monthClose)
    .where(and(eq(schema.monthClose.workspaceId, workspaceId), eq(schema.monthClose.status, "closed")));
  return new Set(rows.map((r) => r.month));
}

export async function loadLocks(workspaceId: string): Promise<Locks> {
  return locksOf(await closedMonths(workspaceId));
}

/** The instant before which everything is closed (the start of the month after the last closed one), or null. */
export async function lockedBefore(workspace: Pick<Workspace, "id" | "timezone">): Promise<Date | null> {
  const closed = [...(await closedMonths(workspace.id))].sort(compareMonths);
  const last = closed[closed.length - 1];
  return last ? monthStart(addMonths(last, 1), workspace) : null;
}
