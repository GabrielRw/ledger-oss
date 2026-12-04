import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { addMonths, monthRange, type MonthFigures, type MonthKey } from "@/engine";
import { monthOf as monthOfIso, totalsByDay } from "@/expenses/days";
import { expensesBetween } from "@/expenses/store";
import { monthContexts } from "@/expenses/totals";
import { addDays } from "@/lib/calendar";
import { effectiveAt } from "@/lib/basis";
import { mrrAt } from "@/lib/metrics";
import { mrrSpans } from "@/lib/overview-data";
import { contributionsSum, receivedSum } from "@/micro/sql";
import { isMicro, loadMicro } from "@/micro/store";
import { firstDayOf, monthOfDay, monthStart } from "./months";

/**
 * A project's month in the engine's terms (SPEC.md → Money logic), from the
 * ledger and the expenses. Refunds, fees and taxes are magnitudes; the
 * engine's net (gross − refunds − fees − taxes) equals the sum of net_base.
 * In micro mode a month also carries what was received and the
 * contributions on it, rounded once for the project's month.
 */

export type MutableFigures = MonthFigures & { paidByPartner: Record<string, bigint> };

export function zeroFigures(): MutableFigures {
  return { gross: 0n, refunds: 0n, fees: 0n, taxes: 0n, expenses: 0n, shared: 0n, mrr: 0n, paidByPartner: {} };
}

export async function monthFigures(workspace: Workspace, projectIds: readonly string[], from: MonthKey, to: MonthKey, now: Date): Promise<Map<string, Map<MonthKey, MutableFigures>>> {
  const months = monthRange(from, to);
  const out = new Map(projectIds.map((id) => [id, new Map(months.map((m) => [m, zeroFigures()]))]));
  if (projectIds.length === 0 || months.length === 0) return out;
  const start = monthStart(from, workspace);
  const end = monthStart(addMonths(to, 1), workspace);
  const at = effectiveAt(workspace);
  const SALE = sql`${schema.entry.type} in ('sale', 'renewal')`;
  const micro = isMicro(workspace) ? await loadMicro(workspace) : null;

  const rows = await db
    .select({
      projectId: schema.entry.projectId,
      month: sql<string>`to_char((${at} at time zone ${workspace.timezone}), 'YYYY-MM')`,
      gross: sql<string>`coalesce(sum(case when ${SALE} then ${schema.entry.grossBase} else 0 end), 0)`,
      other: sql<string>`coalesce(sum(case when ${SALE} then 0 else ${schema.entry.grossBase} end), 0)`,
      fees: sql<string>`coalesce(sum(${schema.entry.feeBase}), 0)`,
      taxes: sql<string>`coalesce(sum(${schema.entry.taxBase}), 0)`,
      received: micro ? receivedSum(workspace) : sql<string>`0`,
      contributions: micro ? contributionsSum(workspace, micro) : sql<string>`0`,
    })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .where(
      and(
        eq(schema.entry.workspaceId, workspace.id),
        inArray(schema.entry.projectId, [...projectIds]),
        sql`${at} >= ${start.toISOString()}::timestamptz`,
        sql`${at} < ${end.toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sql`1`, sql`2`);
  for (const r of rows) {
    const f = r.projectId ? out.get(r.projectId)?.get(r.month) : undefined;
    if (!f) continue;
    f.gross = BigInt(r.gross);
    f.refunds = -BigInt(r.other);
    f.fees = BigInt(r.fees);
    f.taxes = BigInt(r.taxes);
    if (micro) {
      f.received = BigInt(r.received);
      f.contributions = BigInt(r.contributions);
    }
  }
  if (micro) {
    for (const byMonth of out.values()) for (const f of byMonth.values()) {
      f.received ??= 0n;
      f.contributions ??= 0n;
    }
  }

  // Expenses: each project's own, and its slice of the shared ones, allocated for their month.
  const facts = await expensesBetween(workspace.id, firstDayOf(from), addDays(firstDayOf(addMonths(to, 1)), -1));
  const contexts = await monthContexts(workspace, [...new Set(facts.filter((e) => e.shared).map((e) => monthOfIso(e.date)))]);
  for (const id of projectIds) {
    const byMonth = out.get(id);
    if (!byMonth) continue;
    for (const [d, e] of totalsByDay(facts, contexts, workspace.sharedAllocation, id)) {
      const f = byMonth.get(monthOfDay(d));
      if (!f) continue;
      f.expenses += e.expenses;
      f.shared += e.shared;
      for (const [partnerId, amount] of e.paidByPartner) f.paidByPartner[partnerId] = (f.paidByPartner[partnerId] ?? 0n) + amount;
    }
  }

  // MRR at the end of each month (now, for the month in progress).
  for (const id of projectIds) {
    const spans = await mrrSpans({ workspace, projectId: id }, start, end, now).catch(() => []);
    const byMonth = out.get(id);
    for (const m of months) {
      const f = byMonth?.get(m);
      if (f) f.mrr = mrrAt(spans, Math.min(monthStart(addMonths(m, 1), workspace).getTime() - 1, now.getTime()));
    }
  }
  return out;
}
