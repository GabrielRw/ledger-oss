import type { Project } from "@/db/schema";
import { withExpenseDays, withExpenseMinutes } from "@/expenses/days";
import type { ExpenseDay } from "@/expenses/days";
import { expenseTotalsByDay, expenseTotalsForProjects, hasAnyExpense } from "@/expenses/totals";
import { partnerCostByDay, withPartnerDays } from "@/split/daily";
import { projectPartners } from "@/split/rules";
import { monthOfDay } from "@/split/months";
import { dashboardBasis } from "./basis";
import type { WorkspaceWithRole } from "./workspace";
import { autoGranularity, effectiveGranularity, parseGranularity, type ChosenGranularity, type Granularity } from "./buckets";
import { dayIn, type Day } from "./calendar";
import { copy } from "./copy";
import { formatDate, formatTime, type Locale } from "./format";
import { buildCards, type CardModel, type Settings } from "./home";
import { isMicro, loadMicro, type Micro } from "@/micro/store";
import { DEFAULT_CARDS, flowValue, keptScaled, MICRO_CARDS, roundContributionsByMonth, zero, type MetricKey, type Totals } from "./metrics";
import { dailyTotals, minuteTotals, mrrSpans, syncState } from "./overview-data";
import { previousRange, rangeInstants, rangeToParams, type CompareMode, type RangePreset } from "./ranges";
import { resolvePageRange, type PageRange } from "@/ui/RangeChip";
import { withParams } from "@/ui/entries";

/**
 * Your overview (Home): the six cards for a range, a granularity, a comparison
 * and a project — on Home and on a project's page. Profit takes expenses
 * off; Your take takes off what partners get by the split, day by day.
 */

export type OverviewParams = { range?: string; from?: string; to?: string; g?: string; compare?: string };

export type Overview = {
  page: PageRange;
  granularity: Granularity;
  shownGranularity: ChosenGranularity;
  compare: CompareMode | null;
  cards: CardModel[];
  updated: string | null;
  sync: Awaited<ReturnType<typeof syncState>>;
  /** Micro mode's rates and options, loaded once for the page. */
  micro: Micro | null;
};

/** A one-day minute series with that day's partner take at midnight, like its expenses. */
function withPartnerMinutes(minutes: Map<number, Totals> | null, amount: bigint | undefined): Map<number, Totals> | null {
  if (!minutes || !amount) return minutes;
  const out = new Map(minutes);
  const t = out.get(0) ?? zero();
  out.set(0, { ...t, partner: t.partner + amount });
  return out;
}

/**
 * A partner's view: Your take is their own share. Every period's "partner"
 * becomes its profit minus that share, so profit − partner is the share.
 */
function shareAsTakeDays(daily: ReadonlyMap<Day, Totals>, shares: ReadonlyMap<Day, bigint>): Map<Day, Totals> {
  const out = new Map<Day, Totals>();
  for (const d of new Set([...daily.keys(), ...shares.keys()])) {
    const t = daily.get(d) ?? zero();
    out.set(d, { ...t, partner: flowValue("profit", t) - (shares.get(d) ?? 0n) });
  }
  return out;
}

function shareAsTakeMinutes(minutes: Map<number, Totals> | null, share: bigint | undefined): Map<number, Totals> | null {
  if (!minutes) return minutes;
  const out = new Map<number, Totals>();
  for (const [m, t] of minutes) out.set(m, { ...t, partner: flowValue("profit", t) });
  const first = out.get(0) ?? zero();
  out.set(0, { ...first, partner: first.partner - (share ?? 0n) });
  return out;
}

/** Whose numbers: everything (owner, accountant), or a partner's projects and own share. */
export type OverviewView = { projectIds: string[] | null; partnerId: string | null };

export async function loadOverview(
  workspace: WorkspaceWithRole,
  projects: readonly Project[],
  project: Project | null,
  sp: OverviewParams,
  fallback: RangePreset,
  now = new Date(),
  view: OverviewView = { projectIds: null, partnerId: null },
): Promise<Overview> {
  const locale = workspace.locale as Locale;
  const tz = workspace.timezone;
  const settings: Settings = { locale, currency: workspace.baseCurrency, timeZone: tz };
  const projectId = project?.id ?? null;
  // Micro mode: the owner's cards count by sale date (contributions estimated); a partner's follow what their statements say.
  const shown = view.partnerId ? workspace : dashboardBasis(workspace);
  const page = await resolvePageRange(shown, sp, fallback, projectId, now);
  const { range, today } = page;
  const chosen = parseGranularity(sp.g);
  const granularity = effectiveGranularity(range, chosen);
  const compare: CompareMode | null = sp.compare === "off" ? null : sp.compare === "year" ? "year" : "period";
  const prev = compare ? previousRange(range, compare) : null;
  const micro = isMicro(workspace) && !view.partnerId ? await loadMicro(workspace) : null;
  const scope = { workspace: shown, projectId, projectIds: projectId ? null : view.projectIds, micro };
  const costsFor = (from: Day, to: Day) =>
    projectId || view.projectIds === null ? expenseTotalsByDay(shown, from, to, projectId) : expenseTotalsForProjects(shown, from, to, view.projectIds);
  const cur = rangeInstants(range, tz);
  const before = prev ? rangeInstants(prev, tz) : null;
  const hourly = granularity === "hour";

  const [sync, curDaily, curMinutes, prevDaily, prevMinutes, spans, anyExpense, curCosts, prevCosts, partnerDays] = await Promise.all([
    syncState(workspace.id),
    hourly ? Promise.resolve(new Map()) : dailyTotals(scope, cur.from, cur.to),
    hourly ? minuteTotals(scope, cur.from, cur.to) : Promise.resolve(null),
    before && !hourly ? dailyTotals(scope, before.from, before.to) : Promise.resolve(new Map()),
    before && hourly ? minuteTotals(scope, before.from, before.to) : Promise.resolve(null),
    // Without an FX rate for a subscription's currency, MRR reads "—" rather than mixing currencies.
    mrrSpans(scope, before?.from ?? cur.from, cur.to, now).catch((e: unknown) => {
      console.error("[overview] MRR unavailable:", e instanceof Error ? e.message : e);
      return null;
    }),
    hasAnyExpense(workspace.id),
    costsFor(range.start, range.end),
    prev ? costsFor(prev.start, prev.end) : Promise.resolve(new Map()),
    partnerCostByDay(shown, project ? [project] : projects, prev && prev.start < range.start ? prev.start : range.start, range.end, now, view.partnerId),
  ]);

  const revenue = withParams("/revenue", {}, { tab: "all", ...rangeToParams(range, "all"), project: projectId ?? undefined });
  const costs = withParams("/expenses", {}, { ...rangeToParams(range, "all"), project: projectId ?? undefined });
  const split = project ? `/projects/${project.id}?tab=split` : "/payouts";
  // A partner reads Home and Payouts only: Explore leads nowhere else for them.
  const hrefs: Partial<Record<MetricKey, string>> = view.projectIds !== null ? { take: "/payouts" } : {
    gross: revenue,
    net: revenue,
    profit: revenue,
    take: split,
    expenses: costs,
    mrr: "/revenue/subscriptions",
    received: revenue,
    contributions: "/reports/declarations",
    after: revenue,
  };

  // Contributions round per calendar month, as declared and as the Split tab shows them.
  const days = (d: Map<Day, Totals>, c: Map<Day, ExpenseDay>) => (view.partnerId ? shareAsTakeDays(withExpenseDays(d, c), partnerDays) : withPartnerDays(withExpenseDays(roundContributionsByMonth(d, monthOfDay), c), partnerDays));
  const minutes = (m: Map<number, Totals> | null, c: ExpenseDay | undefined, start: Day) =>
    view.partnerId ? shareAsTakeMinutes(withExpenseMinutes(m, c), partnerDays.get(start)) : withPartnerMinutes(withExpenseMinutes(m, c), partnerDays.get(start));
  const cards = buildCards({
    now,
    today,
    current: { range, granularity, daily: days(curDaily, curCosts), byMinute: minutes(curMinutes, curCosts.get(range.start), range.start) },
    previous: prev ? { range: prev, granularity, daily: days(prevDaily, prevCosts), byMinute: minutes(prevMinutes, prevCosts.get(prev.start), prev.start) } : null,
    mrr: spans,
    empty: !sync.connected,
    hasExpenses: anyExpense,
    settings,
    cards: micro ? MICRO_CARDS : DEFAULT_CARDS,
    hrefs,
  });

  // Each partner of the projects shown (one project, or all of them): what to pay them for the range,
  // and what they keep after their own rate.
  const partnerCards: CardModel[] = [];
  if (!view.partnerId) {
    const from = prev && prev.start < range.start ? prev.start : range.start;
    const theirs = new Map<string, { partner: Awaited<ReturnType<typeof projectPartners>>[number]["partner"]; projects: Project[] }>();
    for (const p of project ? [project] : projects) {
      for (const { partner } of await projectPartners(p.id)) {
        const entry = theirs.get(partner.id) ?? { partner, projects: [] };
        entry.projects.push(p);
        theirs.set(partner.id, entry);
      }
    }
    for (const { partner, projects: partnerProjects } of theirs.values()) {
      const shares = await partnerCostByDay(shown, partnerProjects, from, range.end, now, partner.id);
      const daily = new Map<Day, Totals>();
      for (const [d, amount] of shares) daily.set(d, { ...zero(), pay: amount, kept: partner.taxRate ? keptScaled(amount, partner.taxRate) : 0n });
      // Hourly (Today): a day's share is known for the day, so it sits at midnight, like Your take's.
      const minutes = (start: Day) => (hourly ? new Map([[0, daily.get(start) ?? zero()]]) : null);
      const built = buildCards({
        now,
        today,
        current: { range, granularity, daily, byMinute: minutes(range.start) },
        previous: prev ? { range: prev, granularity, daily, byMinute: minutes(prev.start) } : null,
        mrr: spans,
        empty: !sync.connected,
        hasExpenses: anyExpense,
        settings,
        cards: partner.taxRate ? ["pay", "keeps"] : ["pay"],
        hrefs: { pay: split, keeps: split },
      });
      for (const c of built) {
        const pay = c.key === "pay";
        partnerCards.push({ ...c, key: `${c.key}:${partner.id}`, title: pay ? copy.cards.toPay(partner.name) : copy.cards.keeps(partner.name), tooltip: pay ? copy.tooltips.toPay : copy.tooltips.keeps });
      }
    }
  }

  const updated = sync.lastSyncedAt
    ? copy.cards.updated(
        dayIn(sync.lastSyncedAt, tz) === today ? formatTime(sync.lastSyncedAt, { locale, timeZone: tz }) : formatDate(sync.lastSyncedAt, { locale, timeZone: tz, now }),
      )
    : null;
  return { page, granularity, shownGranularity: chosen ?? autoGranularity(range), compare, cards: [...cards, ...partnerCards], updated, sync, micro };
}
