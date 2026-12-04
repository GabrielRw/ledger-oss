import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { addDays, day, daysInMonth, parseIsoDay, startOfDay, ymd, type Day } from "@/lib/calendar";
import { effectiveAt } from "@/lib/basis";
import { monthOf, totalsByDay, type ExpenseDay, type ExpenseFact, type MonthContext } from "./days";
import { expensesBetween } from "./store";

/**
 * Expense totals by day from the database, for Home and the split engine:
 * the rows, the month contexts shared expenses are allocated in, then the
 * pure arithmetic in ./days.
 */

/** Which projects each month sees as active, and their nets (for By revenue). */
export async function monthContexts(workspace: Workspace, months: readonly string[]): Promise<MonthContext> {
  const out: MonthContext = new Map();
  if (months.length === 0) return out;
  const projects = await db
    .select({ id: schema.project.id, startDate: schema.project.startDate, archivedAt: schema.project.archivedAt })
    .from(schema.project)
    .where(eq(schema.project.workspaceId, workspace.id))
    .orderBy(schema.project.createdAt, schema.project.name);
  const sorted = [...months].sort();
  const first = parseIsoDay(`${sorted[0]}-01`) as Day;
  const lastMonth = sorted[sorted.length - 1] as string;
  const { y, m } = ymd(parseIsoDay(`${lastMonth}-01`) as Day);
  const after = addDays(day(y, m, daysInMonth(y, m)), 1);
  const nets = await db
    .select({
      month: sql<string>`to_char((${effectiveAt(workspace)} at time zone ${workspace.timezone}), 'YYYY-MM')`,
      projectId: schema.entry.projectId,
      net: sql<string>`coalesce(sum(${schema.entry.netBase}), 0)`,
    })
    .from(schema.entry)
    .where(
      and(
        eq(schema.entry.workspaceId, workspace.id),
        sql`${effectiveAt(workspace)} >= ${startOfDay(first, workspace.timezone).toISOString()}::timestamptz`,
        sql`${effectiveAt(workspace)} < ${startOfDay(after, workspace.timezone).toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sql`1`, schema.entry.projectId);
  const netOf = new Map(nets.map((n) => [`${n.month}|${n.projectId}`, BigInt(n.net)]));
  // Suggested projects start the day they were suggested; their history says when they really began.
  const firsts = await db
    .select({ projectId: schema.entry.projectId, first: sql<string>`to_char((min(${schema.entry.occurredAt}) at time zone ${workspace.timezone})::date, 'YYYY-MM-DD')` })
    .from(schema.entry)
    .where(eq(schema.entry.workspaceId, workspace.id))
    .groupBy(schema.entry.projectId);
  const firstOf = new Map(firsts.filter((f) => f.projectId).map((f) => [f.projectId as string, parseIsoDay(f.first)]));
  for (const month of sorted) {
    const start = parseIsoDay(`${month}-01`) as Day;
    const { y: yy, m: mm } = ymd(start);
    const end = day(yy, mm, daysInMonth(yy, mm));
    const startsAt = startOfDay(start, workspace.timezone).getTime();
    out.set(
      month,
      projects.map((p) => ({
        id: p.id,
        active: Math.min(parseIsoDay(p.startDate) ?? start, firstOf.get(p.id) ?? Number.POSITIVE_INFINITY) <= end && (p.archivedAt === null || p.archivedAt.getTime() >= startsAt),
        net: netOf.get(`${month}|${p.id}`) ?? 0n,
      })),
    );
  }
  return out;
}

export async function expenseTotalsByDay(workspace: Workspace, from: Day, to: Day, projectId: string | null): Promise<Map<Day, ExpenseDay>> {
  const rows: ExpenseFact[] = await expensesBetween(workspace.id, from, to);
  const months = projectId === null ? [] : [...new Set(rows.filter((e) => e.shared).map((e) => monthOf(e.date)))];
  return totalsByDay(rows, await monthContexts(workspace, months), workspace.sharedAllocation, projectId);
}

/** A partner's view: the expenses of their projects, each one's own and its slice of the shared ones, added up. */
export async function expenseTotalsForProjects(workspace: Workspace, from: Day, to: Day, projectIds: readonly string[]): Promise<Map<Day, ExpenseDay>> {
  const out = new Map<Day, ExpenseDay>();
  if (projectIds.length === 0) return out;
  const rows: ExpenseFact[] = await expensesBetween(workspace.id, from, to);
  const contexts = await monthContexts(workspace, [...new Set(rows.filter((e) => e.shared).map((e) => monthOf(e.date)))]);
  for (const id of projectIds) {
    for (const [d, e] of totalsByDay(rows, contexts, workspace.sharedAllocation, id)) {
      const v = out.get(d) ?? { expenses: 0n, shared: 0n, paidByPartner: new Map<string, bigint>() };
      v.expenses += e.expenses;
      v.shared += e.shared;
      for (const [p, amount] of e.paidByPartner) v.paidByPartner.set(p, (v.paidByPartner.get(p) ?? 0n) + amount);
      out.set(d, v);
    }
  }
  return out;
}

/** True once the workspace has recorded any expense: until then the Expenses card reads "—". */
export async function hasAnyExpense(workspaceId: string): Promise<boolean> {
  const [row] = await db.select({ id: schema.expense.id }).from(schema.expense).where(eq(schema.expense.workspaceId, workspaceId)).limit(1);
  return Boolean(row);
}
