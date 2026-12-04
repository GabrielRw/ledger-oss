import { and, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Project, Workspace } from "@/db/schema";
import { addMonths, compareMonths, monthRange, type MonthKey } from "@/engine";
import { audit } from "@/lib/audit";
import { addDays, isoDay } from "@/lib/calendar";
import { effectiveAt } from "@/lib/basis";
import { contributionsSum, receivedSum } from "@/micro/sql";
import { isMicro, loadMicro } from "@/micro/store";
import { encodeFigures, encodeResult, encodeState } from "./codec";
import { closedMonths } from "./locks";
import { firstDayOf, monthStart } from "./months";
import { currentMonth, runProjects, startMonthOf, type ProjectRun } from "./run";

/**
 * Month close (UF-26 to UF-28). Months close in order: closing one closes
 * every open month before it, once each passes its checks (nothing
 * unmapped, no Over, every rule runs). A closed month keeps its figures,
 * allocations and the rules that made them; reopening one reopens every
 * closed month after it, since their carried state depended on it.
 */

/** Micro mode adds what was received and the contributions on it; profit is then after contributions. */
export type WorkspaceMonth = { gross: bigint; refunds: bigint; fees: bigint; taxes: bigint; net: bigint; expenses: bigint; profit: bigint; received: bigint; contributions: bigint };

const ZERO: WorkspaceMonth = { gross: 0n, refunds: 0n, fees: 0n, taxes: 0n, net: 0n, expenses: 0n, profit: 0n, received: 0n, contributions: 0n };

/** Everything the workspace earned and spent per month, every project and none (Reports). */
export async function workspaceMonths(workspace: Workspace, from: MonthKey, to: MonthKey): Promise<Map<MonthKey, WorkspaceMonth>> {
  const out = new Map(monthRange(from, to).map((m) => [m, { ...ZERO }]));
  const at = effectiveAt(workspace);
  const SALE = sql`${schema.entry.type} in ('sale', 'renewal')`;
  const micro = isMicro(workspace) ? await loadMicro(workspace) : null;
  const entries = await db
    .select({
      month: sql<string>`to_char((${at} at time zone ${workspace.timezone}), 'YYYY-MM')`,
      gross: sql<string>`coalesce(sum(case when ${SALE} then ${schema.entry.grossBase} else 0 end), 0)`,
      other: sql<string>`coalesce(sum(case when ${SALE} then 0 else ${schema.entry.grossBase} end), 0)`,
      fees: sql<string>`coalesce(sum(${schema.entry.feeBase}), 0)`,
      taxes: sql<string>`coalesce(sum(${schema.entry.taxBase}), 0)`,
      net: sql<string>`coalesce(sum(${schema.entry.netBase}), 0)`,
      received: micro ? receivedSum(workspace) : sql<string>`0`,
      contributions: micro ? contributionsSum(workspace, micro) : sql<string>`0`,
    })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .where(
      and(
        eq(schema.entry.workspaceId, workspace.id),
        sql`${at} >= ${monthStart(from, workspace).toISOString()}::timestamptz`,
        sql`${at} < ${monthStart(addMonths(to, 1), workspace).toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sql`1`);
  for (const r of entries) {
    const m = out.get(r.month);
    if (!m) continue;
    m.gross = BigInt(r.gross);
    m.refunds = -BigInt(r.other);
    m.fees = BigInt(r.fees);
    m.taxes = BigInt(r.taxes);
    m.net = BigInt(r.net);
    m.received = BigInt(r.received);
    m.contributions = BigInt(r.contributions);
  }
  const costs = await db
    .select({ month: sql<string>`to_char(${schema.expense.date}, 'YYYY-MM')`, amount: sql<string>`coalesce(sum(${schema.expense.amountBase}), 0)` })
    .from(schema.expense)
    .where(
      and(
        eq(schema.expense.workspaceId, workspace.id),
        gte(schema.expense.date, isoDay(firstDayOf(from))),
        lte(schema.expense.date, isoDay(addDays(firstDayOf(addMonths(to, 1)), -1))),
      ),
    )
    .groupBy(sql`1`);
  for (const r of costs) {
    const m = out.get(r.month);
    if (m) m.expenses = BigInt(r.amount);
  }
  for (const m of out.values()) m.profit = m.net - m.expenses - m.contributions;
  return out;
}

/** The first month with anything in it: an entry, an expense, or a project's start. */
export async function firstMonth(workspace: Workspace): Promise<MonthKey | null> {
  const at = effectiveAt(workspace);
  const [[e], [x], [p]] = await Promise.all([
    db
      .select({ m: sql<string | null>`to_char((min(${at}) at time zone ${workspace.timezone}), 'YYYY-MM')` })
      .from(schema.entry)
      .where(eq(schema.entry.workspaceId, workspace.id)),
    db
      .select({ m: sql<string | null>`to_char(min(${schema.expense.date}), 'YYYY-MM')` })
      .from(schema.expense)
      .where(eq(schema.expense.workspaceId, workspace.id)),
    db
      .select({ m: sql<string | null>`to_char(min(${schema.project.startDate}), 'YYYY-MM')` })
      .from(schema.project)
      .where(eq(schema.project.workspaceId, workspace.id)),
  ]);
  const months = [e?.m, x?.m, p?.m].filter((m): m is string => typeof m === "string");
  return months.sort(compareMonths)[0] ?? null;
}

export type MonthCheck = {
  month: MonthKey;
  unmapped: number;
  /** Projects whose partners take more than is distributable that month. */
  over: string[];
  /** Projects whose rules can't run that month. */
  failing: string[];
};

export function passes(c: MonthCheck): boolean {
  return c.unmapped === 0 && c.over.length === 0 && c.failing.length === 0;
}

/** Unmapped entries per month, for the close checks. */
async function unmappedByMonth(workspace: Workspace, from: MonthKey, to: MonthKey): Promise<Map<MonthKey, number>> {
  const at = effectiveAt(workspace);
  const rows = await db
    .select({ month: sql<string>`to_char((${at} at time zone ${workspace.timezone}), 'YYYY-MM')`, n: sql<number>`count(*)::int` })
    .from(schema.entry)
    .where(
      and(
        eq(schema.entry.workspaceId, workspace.id),
        isNull(schema.entry.projectId),
        sql`${at} >= ${monthStart(from, workspace).toISOString()}::timestamptz`,
        sql`${at} < ${monthStart(addMonths(to, 1), workspace).toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sql`1`);
  return new Map(rows.map((r) => [r.month, Number(r.n)]));
}

/** The open months a Close on `through` would close, oldest first. */
export async function monthsToClose(workspace: Workspace, through: MonthKey): Promise<MonthKey[]> {
  const closed = await closedMonths(workspace.id);
  const first = await firstMonth(workspace);
  const start = first && compareMonths(first, through) < 0 ? first : through;
  return monthRange(start, through).filter((m) => !closed.has(m));
}

/** Checks for each month a Close on `through` would close, with the runs they came from. */
export async function closeChecks(workspace: Workspace, through: MonthKey, now = new Date()): Promise<{ months: MonthKey[]; checks: MonthCheck[]; runs: Map<string, ProjectRun> }> {
  const months = await monthsToClose(workspace, through);
  const projects = await db.select().from(schema.project).where(eq(schema.project.workspaceId, workspace.id));
  const runs = await runProjects(workspace, projects, through, now);
  if (months.length === 0) return { months, checks: [], runs };
  const unmapped = await unmappedByMonth(workspace, months[0] as MonthKey, through);
  const checks = months.map((month): MonthCheck => {
    const over: string[] = [];
    const failing: string[] = [];
    for (const run of runs.values()) {
      const row = run.months.find((m) => m.month === month);
      if (!row) continue;
      if (row.error) failing.push(run.project.name);
      else if (row.result?.over) over.push(run.project.name);
    }
    return { month, unmapped: unmapped.get(month) ?? 0, over, failing };
  });
  return { months, checks, runs };
}

export type CloseOutcome = { closed: MonthKey[] } | { refused: "current" | "nothing" | "checks"; checks?: MonthCheck[] };

/** UF-26: closes `through` and every open month before it, or nothing if any of them fails its checks. */
export async function closeThrough(workspace: Workspace, actorUserId: string | null, through: MonthKey, now = new Date()): Promise<CloseOutcome> {
  if (compareMonths(through, currentMonth(workspace, now)) >= 0) return { refused: "current" };
  const { months, checks, runs } = await closeChecks(workspace, through, now);
  if (months.length === 0) return { refused: "nothing" };
  if (!checks.every(passes)) return { refused: "checks", checks };
  const totals = await workspaceMonths(workspace, months[0] as MonthKey, through);
  const at = new Date();

  await db.transaction(async (tx) => {
    for (const month of months) {
      const t = totals.get(month);
      const workspaceTotals = Object.fromEntries(Object.entries(t ?? ZERO).map(([k, v]) => [k, (v as bigint).toString()]));
      await tx
        .insert(schema.monthClose)
        .values({ workspaceId: workspace.id, month, status: "closed", totals: workspaceTotals, closedAt: at, closedBy: actorUserId })
        .onConflictDoUpdate({ target: [schema.monthClose.workspaceId, schema.monthClose.month], set: { status: "closed", totals: workspaceTotals, closedAt: at, closedBy: actorUserId, updatedAt: at } });
      for (const run of runs.values()) {
        const row = run.months.find((m) => m.month === month);
        if (!row?.result || row.closed) continue;
        const values = {
          status: "closed" as const,
          totals: { figures: encodeFigures(row.figures), result: encodeResult(row.result) },
          state: encodeState(row.result.state),
          closedAt: at,
          closedBy: actorUserId,
          updatedAt: at,
        };
        const [period] = await tx
          .insert(schema.period)
          .values({ workspaceId: workspace.id, projectId: run.project.id, month, ...values })
          .onConflictDoUpdate({ target: [schema.period.projectId, schema.period.month], set: values })
          .returning({ id: schema.period.id });
        if (!period) continue;
        await tx.delete(schema.allocation).where(eq(schema.allocation.periodId, period.id));
        const positions = new Map(run.partners.map((p) => [p.partner.id, p.position]));
        const specs = new Map(run.versions.map((v) => [v.id, v.rule]));
        for (const a of row.result.partners) {
          await tx.insert(schema.allocation).values({
            workspaceId: workspace.id,
            periodId: period.id,
            partnerId: a.partnerId,
            share: a.share,
            reimbursement: a.reimbursement,
            total: a.total,
            ruleSnapshot: { ruleVersionId: a.ruleVersionId, formula: a.formula, rule: specs.get(a.ruleVersionId) ?? null, position: positions.get(a.partnerId) ?? null },
          });
        }
      }
    }
  });
  await audit(workspace.id, actorUserId, "month.close", `month:${through}`, { after: { months, projects: runs.size } });
  return { closed: months };
}

/** UF-28: reopens `from` and every closed month after it. The caller has checked a recent sign-in. */
export async function reopenFrom(workspace: Workspace, actorUserId: string | null, from: MonthKey): Promise<MonthKey[]> {
  const closed = [...(await closedMonths(workspace.id))].filter((m) => compareMonths(m, from) >= 0).sort(compareMonths);
  if (closed.length === 0) return [];
  const at = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(schema.monthClose)
      .set({ status: "open", reopenedAt: at, updatedAt: at })
      .where(and(eq(schema.monthClose.workspaceId, workspace.id), inArray(schema.monthClose.month, closed)));
    const periods = await tx
      .select({ id: schema.period.id })
      .from(schema.period)
      .where(and(eq(schema.period.workspaceId, workspace.id), inArray(schema.period.month, closed)));
    if (periods.length > 0) {
      await tx.delete(schema.allocation).where(inArray(schema.allocation.periodId, periods.map((p) => p.id)));
      await tx.update(schema.period).set({ status: "open", updatedAt: at }).where(inArray(schema.period.id, periods.map((p) => p.id)));
    }
  });
  await audit(workspace.id, actorUserId, "month.reopen", `month:${from}`, { before: { months: closed } });
  return closed;
}

/** Status per month for Reports, from the workspace's first month to this one. */
export async function monthStatuses(workspace: Workspace): Promise<Map<MonthKey, { status: "open" | "closed"; totals: Record<string, string> | null; closedAt: Date | null }>> {
  const rows = await db.select().from(schema.monthClose).where(eq(schema.monthClose.workspaceId, workspace.id));
  return new Map(rows.map((r) => [r.month, { status: r.status, totals: r.totals ?? null, closedAt: r.closedAt }]));
}

export function projectsActiveIn(projects: readonly Project[], month: MonthKey): Project[] {
  return projects.filter((p) => compareMonths(startMonthOf(p), month) <= 0);
}
