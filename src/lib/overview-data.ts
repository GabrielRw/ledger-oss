import { and, desc, eq, gt, inArray, isNotNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { getRate } from "@/integrations/fx";
import { convertMinor } from "@/integrations/fx/convert";
import { contributionsScaledSum, receivedSum } from "@/micro/sql";
import type { Micro } from "@/micro/store";
import { effectiveAt } from "./basis";
import { dayIn, isoDay, parseIsoDay, type Day } from "./calendar";
import { periodMrrSpan, stripeMrrSpan, zero, type MrrSpan, type Totals } from "./metrics";

/**
 * Reads for Home (DESIGN.md §7). Every query is scoped by workspace and,
 * when given, by project. Amounts are already in the base currency
 * (`*_base`, converted at the entry date's rate by the ingest layer).
 * Expenses join in on Home (src/expenses/totals.ts), partner shares from
 * src/split/daily.ts. In micro mode (`micro` given) they add what was
 * received and the contributions on it.
 */

export type Scope = {
  workspace: Workspace;
  projectId?: string | null;
  /** A partner's view: only these projects (an empty list sees nothing). Ignored when `projectId` is set. */
  projectIds?: readonly string[] | null;
  micro?: Micro | null;
};

/** The project condition of a scope on a project column: one project, a partner's projects, or all. */
export function projectCondition(scope: Pick<Scope, "projectId" | "projectIds">, column: typeof schema.entry.projectId | typeof schema.subscription.projectId): SQL | undefined {
  if (scope.projectId) return eq(column, scope.projectId);
  if (scope.projectIds) return scope.projectIds.length > 0 ? inArray(column, [...scope.projectIds]) : sql`false`;
  return undefined;
}

const basisColumn = effectiveAt;

/** Instants go in as ISO strings: postgres-js can't serialise a bare Date inside a raw fragment. */
function scopeWhere(scope: Scope, from: Date, to: Date): SQL | undefined {
  const at = basisColumn(scope.workspace);
  return and(
    eq(schema.entry.workspaceId, scope.workspace.id),
    sql`${at} >= ${from.toISOString()}::timestamptz`,
    sql`${at} < ${to.toISOString()}::timestamptz`,
    projectCondition(scope, schema.entry.projectId),
  );
}

const SALES = sql`${schema.entry.type} in ('sale', 'renewal')`;
const LOSSES = sql`${schema.entry.type} in ('refund', 'dispute')`;

function sumsFor({ workspace, micro }: Scope) {
  return {
    gross: sql<string>`coalesce(sum(case when ${SALES} then ${schema.entry.grossBase} else 0 end), 0)`,
    net: sql<string>`coalesce(sum(${schema.entry.netBase}), 0)`,
    refunds: sql<string>`coalesce(sum(case when ${LOSSES} then ${schema.entry.netBase} else 0 end), 0)`,
    fees: sql<string>`coalesce(sum(${schema.entry.feeBase}), 0)`,
    taxes: sql<string>`coalesce(sum(${schema.entry.taxBase}), 0)`,
    received: micro ? receivedSum(workspace) : sql<string>`0`,
    contributions: micro ? contributionsScaledSum(workspace, micro) : sql<string>`0`,
  };
}

type SumRow = { gross: string; net: string; refunds: string; fees: string; taxes: string; received: string; contributions: string };

function toTotals(row: SumRow): Totals {
  return {
    ...zero(),
    gross: BigInt(row.gross),
    net: BigInt(row.net),
    refunds: BigInt(row.refunds),
    fees: BigInt(row.fees),
    taxes: BigInt(row.taxes),
    received: BigInt(row.received),
    contributions: BigInt(row.contributions),
  };
}

/** Totals per civil day of the workspace timezone, for [from, to). */
export async function dailyTotals(scope: Scope, from: Date, to: Date): Promise<Map<Day, Totals>> {
  const dayExpr = sql<string>`to_char((${basisColumn(scope.workspace)} at time zone ${scope.workspace.timezone})::date, 'YYYY-MM-DD')`;
  const rows = await db
    .select({ day: dayExpr, ...sumsFor(scope) })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .where(scopeWhere(scope, from, to))
    .groupBy(sql`1`);
  const out = new Map<Day, Totals>();
  for (const r of rows) {
    const d = parseIsoDay(r.day);
    if (d !== null) out.set(d, toTotals(r));
  }
  return out;
}

/** Totals per minute since `from` (the start of a day), for the Today chart and hourly buckets. */
export async function minuteTotals(scope: Scope, from: Date, to: Date): Promise<Map<number, Totals>> {
  const minuteExpr = sql<number>`floor(extract(epoch from (${basisColumn(scope.workspace)} - ${from.toISOString()}::timestamptz)) / 60)::int`;
  const rows = await db
    .select({ minute: minuteExpr, ...sumsFor(scope) })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .where(scopeWhere(scope, from, to))
    .groupBy(sql`1`);
  return new Map(rows.map((r) => [Number(r.minute), toTotals(r)]));
}

/** The first day with an entry or an expense, for "All time". A project counts the shared expenses it may carry. */
export async function earliestDay(scope: Scope): Promise<Day | null> {
  const at = basisColumn(scope.workspace);
  const [[row], [cost]] = await Promise.all([
    db
      .select({ first: sql<Date | null>`min(${at})` })
      .from(schema.entry)
      .where(and(eq(schema.entry.workspaceId, scope.workspace.id), projectCondition(scope, schema.entry.projectId))),
    db
      .select({ first: sql<string | null>`min(${schema.expense.date})::text` })
      .from(schema.expense)
      .where(
        and(
          eq(schema.expense.workspaceId, scope.workspace.id),
          scope.projectId
            ? or(eq(schema.expense.projectId, scope.projectId), eq(schema.expense.shared, true))
            : scope.projectIds
              ? or(scope.projectIds.length > 0 ? inArray(schema.expense.projectId, [...scope.projectIds]) : sql`false`, eq(schema.expense.shared, true))
              : undefined,
        ),
      ),
  ]);
  const first = row?.first ? dayIn(new Date(row.first), scope.workspace.timezone) : null;
  const firstCost = cost?.first ? parseIsoDay(cost.first) : null;
  if (first === null) return firstCost;
  return firstCost === null ? first : (Math.min(first, firstCost) as Day);
}

/**
 * Every stretch of time a subscription added to MRR and that overlaps
 * [from, to): Stripe subscriptions (their monthly price, converted at
 * today's rate so the line shows subscriptions, not currency moves) and
 * store periods from RevenueCat (price before tax, converted on the sale date).
 */
export async function mrrSpans(scope: Scope, from: Date, to: Date, now: Date): Promise<MrrSpan[]> {
  const { workspace } = scope;
  const project = (col: typeof schema.subscription.projectId | typeof schema.entry.projectId) => projectCondition(scope, col);

  const [subs, periods] = await Promise.all([
    db
      .select()
      .from(schema.subscription)
      .where(and(eq(schema.subscription.workspaceId, workspace.id), project(schema.subscription.projectId))),
    db
      .select({
        periodStart: schema.entry.periodStart,
        periodEnd: schema.entry.periodEnd,
        grossBase: schema.entry.grossBase,
        taxBase: schema.entry.taxBase,
        status: schema.entry.status,
      })
      .from(schema.entry)
      .where(
        and(
          eq(schema.entry.workspaceId, workspace.id),
          inArray(schema.entry.type, ["sale", "renewal"]),
          isNotNull(schema.entry.periodStart),
          lt(schema.entry.periodStart, to),
          gt(schema.entry.periodEnd, from),
          ne(schema.entry.status, "refunded"),
          project(schema.entry.projectId),
        ),
      ),
  ]);

  const today = isoDay(dayIn(now, workspace.timezone));
  const rates = new Map<string, string>();
  for (const currency of new Set(subs.map((s) => s.currency))) {
    if (currency !== workspace.baseCurrency) rates.set(currency, (await getRate(today, currency, workspace.baseCurrency)).rate);
  }

  const spans: MrrSpan[] = [];
  for (const s of subs) {
    const rate = rates.get(s.currency);
    const span = stripeMrrSpan(s, (amount) => (rate ? convertMinor(amount, s.currency, workspace.baseCurrency, rate) : amount), now.getTime());
    if (span && span.start < to.getTime() && (span.end === null || span.end > from.getTime())) spans.push(span);
  }
  for (const p of periods) {
    const span = periodMrrSpan({ periodStart: p.periodStart, periodEnd: p.periodEnd, amount: p.grossBase - p.taxBase, status: p.status });
    if (span) spans.push(span);
  }
  return spans;
}

/** Whether a source is still filling in (the Today chart says Syncing), and when data last arrived. */
export async function syncState(workspaceId: string): Promise<{ syncing: boolean; connected: boolean; lastSyncedAt: Date | null }> {
  const conns = await db
    .select({ status: schema.connection.status, lastSyncedAt: schema.connection.lastSyncedAt })
    .from(schema.connection)
    .where(eq(schema.connection.workspaceId, workspaceId))
    .orderBy(desc(schema.connection.lastSyncedAt));
  const synced = conns.map((c) => c.lastSyncedAt).filter((d): d is Date => d !== null);
  return {
    syncing: conns.some((c) => c.status === "syncing"),
    connected: synced.length > 0,
    lastSyncedAt: synced.length > 0 ? new Date(Math.max(...synced.map((d) => d.getTime()))) : null,
  };
}
