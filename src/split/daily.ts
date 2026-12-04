import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Project, Workspace } from "@/db/schema";
import { addMonths, computeMonth, INITIAL_STATE, monthRange, resolveRules, RuleError } from "@/engine";
import { monthOf as monthOfIso, totalsByDay } from "@/expenses/days";
import { expensesBetween } from "@/expenses/store";
import { monthContexts } from "@/expenses/totals";
import { addDays, dayIn, parseIsoDay, startOfDay, type Day } from "@/lib/calendar";
import { effectiveAt } from "@/lib/basis";
import { contributionCents, mrrAt, ZERO, type Totals } from "@/lib/metrics";
import { mrrSpans } from "@/lib/overview-data";
import { contributionsScaledSum, receivedSum } from "@/micro/sql";
import { isMicro, loadMicro } from "@/micro/store";
import { firstDayOf, monthOfDay } from "./months";
import { zeroFigures, type MutableFigures } from "./figures";
import { runProjects } from "./run";

/**
 * What partners take, day by day, for Your take on Home (SPEC.md → Home:
 * "What's left for you after partner splits"). A month's split is only
 * known for the month, so each day gets what the split of the month so far
 * grew by that day: at the month's end the days add up to the month exactly.
 */
export async function partnerCostByDay(
  workspace: Workspace,
  projects: readonly Project[],
  from: Day,
  to: Day,
  now = new Date(),
  /** A partner's view: what this partner gets, rather than what all partners take. */
  partnerId: string | null = null,
): Promise<Map<Day, bigint>> {
  const out = new Map<Day, bigint>();
  const today = dayIn(now, workspace.timezone);
  const last = to < today ? to : today;
  if (projects.length === 0 || last < from) return out;
  const firstMonth = monthOfDay(from);
  const lastMonth = monthOfDay(last);
  const runs = await runProjects(workspace, projects, lastMonth, now);
  const ids = projects.map((p) => p.id);
  const start = firstDayOf(firstMonth);

  // Daily ledger totals per project, from the first month's first day.
  const at = effectiveAt(workspace);
  const SALE = sql`${schema.entry.type} in ('sale', 'renewal')`;
  const micro = isMicro(workspace) ? await loadMicro(workspace) : null;
  const rows = await db
    .select({
      projectId: schema.entry.projectId,
      day: sql<string>`to_char((${at} at time zone ${workspace.timezone})::date, 'YYYY-MM-DD')`,
      gross: sql<string>`coalesce(sum(case when ${SALE} then ${schema.entry.grossBase} else 0 end), 0)`,
      other: sql<string>`coalesce(sum(case when ${SALE} then 0 else ${schema.entry.grossBase} end), 0)`,
      fees: sql<string>`coalesce(sum(${schema.entry.feeBase}), 0)`,
      taxes: sql<string>`coalesce(sum(${schema.entry.taxBase}), 0)`,
      received: micro ? receivedSum(workspace) : sql<string>`0`,
      contributions: micro ? contributionsScaledSum(workspace, micro) : sql<string>`0`,
    })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .where(
      and(
        eq(schema.entry.workspaceId, workspace.id),
        inArray(schema.entry.projectId, ids),
        sql`${at} >= ${startOfDay(start, workspace.timezone).toISOString()}::timestamptz`,
        sql`${at} < ${startOfDay(addDays(last, 1), workspace.timezone).toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sql`1`, sql`2`);
  type DayLedger = { gross: bigint; refunds: bigint; fees: bigint; taxes: bigint; received: bigint; contributions: bigint };
  const ledger = new Map<string, Map<Day, DayLedger>>();
  for (const r of rows) {
    const d = parseIsoDay(r.day);
    if (!r.projectId || d === null) continue;
    const m = ledger.get(r.projectId) ?? new Map<Day, DayLedger>();
    m.set(d, { gross: BigInt(r.gross), refunds: -BigInt(r.other), fees: BigInt(r.fees), taxes: BigInt(r.taxes), received: BigInt(r.received), contributions: BigInt(r.contributions) });
    ledger.set(r.projectId, m);
  }
  const facts = await expensesBetween(workspace.id, start, last);
  const contexts = await monthContexts(workspace, [...new Set(facts.filter((e) => e.shared).map((e) => monthOfIso(e.date)))]);

  for (const project of projects) {
    const run = runs.get(project.id);
    if (!run || run.months.length === 0) continue;
    if (run.versions.length === 0 && !project.reimburseFirst) continue; // nobody to pay
    const costs = totalsByDay(facts, contexts, workspace.sharedAllocation, project.id);
    const spans = await mrrSpans({ workspace, projectId: project.id }, startOfDay(start, workspace.timezone), startOfDay(addDays(last, 1), workspace.timezone), now).catch(() => []);
    const days = ledger.get(project.id) ?? new Map();

    for (const month of monthRange(firstMonth, lastMonth)) {
      const index = run.months.findIndex((m) => m.month === month);
      const row = run.months[index];
      if (!row || row.error) continue;
      const before = index > 0 ? (run.months[index - 1]?.result?.state ?? INITIAL_STATE) : INITIAL_STATE;
      const rules = resolveRules(run.versions, month);
      const sofar: MutableFigures = zeroFigures();
      let contributed = 0n; // exact, scaled: rounded once for the month so far
      let previous = 0n;
      const monthEnd = addDays(firstDayOf(addMonths(month, 1)), -1);
      for (let d = firstDayOf(month); d <= monthEnd && d <= last; d = addDays(d, 1)) {
        const l = days.get(d);
        if (l) {
          sofar.gross += l.gross;
          sofar.refunds += l.refunds;
          sofar.fees += l.fees;
          sofar.taxes += l.taxes;
          if (micro) {
            sofar.received = (sofar.received ?? 0n) + l.received;
            contributed += l.contributions;
          }
        }
        if (micro) {
          sofar.received ??= 0n;
          sofar.contributions = contributionCents(contributed);
        }
        const e = costs.get(d);
        if (e) {
          sofar.expenses += e.expenses;
          sofar.shared += e.shared;
          for (const [partnerId, amount] of e.paidByPartner) sofar.paidByPartner[partnerId] = (sofar.paidByPartner[partnerId] ?? 0n) + amount;
        }
        sofar.mrr = mrrAt(spans, Math.min(startOfDay(addDays(d, 1), workspace.timezone).getTime() - 1, now.getTime()));
        let cost = previous;
        try {
          const r = computeMonth(run.settings, month, sofar, rules, before);
          // What partners take, net of paying back their own expenses; or one partner's total.
          cost = partnerId ? (r.partners.find((p) => p.partnerId === partnerId)?.total ?? 0n) : r.profit - r.owner;
        } catch (err) {
          if (!(err instanceof RuleError)) throw err;
        }
        if (d >= from) out.set(d, (out.get(d) ?? 0n) + (cost - previous));
        previous = cost;
      }
    }
  }
  return out;
}

/** Each day's partner take added into that day's totals (Your take = profit − partner). */
export function withPartnerDays(daily: ReadonlyMap<Day, Totals>, partner: ReadonlyMap<Day, bigint>): Map<Day, Totals> {
  const out = new Map(daily);
  for (const [d, amount] of partner) {
    const t = out.get(d);
    out.set(d, { ...(t ?? ZERO), partner: (t?.partner ?? 0n) + amount });
  }
  return out;
}
