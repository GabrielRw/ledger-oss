import Link from "next/link";
import { withExpenseMinutes } from "@/expenses/days";
import { expenseTotalsByDay, expenseTotalsForProjects } from "@/expenses/totals";
import { GRANULARITY_LABELS, type ChosenGranularity } from "@/lib/buckets";
import { addDays, noonUtc, parseIsoDay, startOfDay, type Day } from "@/lib/calendar";
import { copy } from "@/lib/copy";
import { currentAccess } from "@/lib/access";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { dashboardBasis } from "@/lib/basis";
import { buildToday, type Settings } from "@/lib/home";
import { loadOverview } from "@/lib/overview";
import { minuteTotals, syncState } from "@/lib/overview-data";
import { allProjects, listProjects } from "@/lib/queries";
import { dueCaption, thresholdCaption, thresholdTitle } from "@/micro/alerts";
import { currentMicroStatus } from "@/micro/status";
import { listPayouts } from "@/payouts/store";
import { owedBalances } from "@/payouts/due";
import { runProjects } from "@/split/run";
import { Button } from "@/ui/Button";
import { withParams } from "@/ui/entries";
import { FilterChip } from "@/ui/FilterChip";
import { CardGroup, FilterRow, PageHeader, Section } from "@/ui/Page";
import { RangeChip } from "@/ui/RangeChip";
import { Full } from "@/ui/shell/Sidebar";
import { CompareChip } from "./_home/CompareChip";
import { OverviewCard } from "./_home/OverviewCard";
import { ThresholdCard } from "./_home/ThresholdCard";
import { TodayBlock } from "./_home/TodayBlock";
import styles from "./Home.module.css";

type Search = { range?: string; from?: string; to?: string; g?: string; compare?: string; project?: string };

/**
 * Home (Home): Today, the rail, and Your overview with its chips and six cards
 * (DESIGN.md §5–§7, UF-17). Filters live in the URL; Today is never filtered.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace, access } = await currentAccess();
  // A partner's Home (UF-33): their projects only, their own share as Your take, read-only.
  const visible = access.projectIds;
  const partnerView = access.role === "cofounder";
  const sp = await searchParams;
  const now = new Date();
  const locale = workspace.locale as Locale;
  const tz = workspace.timezone;
  const settings: Settings = { locale, currency: workspace.baseCurrency, timeZone: tz };
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);

  const seen = <T extends { id: string }>(list: T[]) => (visible === null ? list : list.filter((p) => visible.includes(p.id)));
  const [projects, every] = await Promise.all([listProjects(workspace.id).then(seen), allProjects(workspace.id).then(seen)]);
  const project = projects.find((p) => p.id === sp.project) ?? null;
  const projectId = project?.id ?? null;

  const [overview, sync, runs, allPayouts, micro] = await Promise.all([
    loadOverview(workspace, every, project, sp, "7d", now, { projectIds: visible, partnerId: access.partnerId }),
    syncState(workspace.id),
    runProjects(workspace, every, undefined, now),
    listPayouts(workspace.id),
    partnerView ? Promise.resolve(null) : currentMicroStatus(workspace),
  ]);
  const payouts = partnerView ? allPayouts.filter((p) => p.partnerId === access.partnerId) : allPayouts;
  // A partner's Today covers their projects.
  // The owner's Today counts sales by sale date in micro mode too, like the cards (dashboardBasis).
  const shown = partnerView ? workspace : dashboardBasis(workspace);
  const everything = { workspace: shown, micro: micro?.micro ?? null, projectIds: visible };
  const { page, compare, cards, updated, shownGranularity } = overview;
  const today = page.today;
  const dayBounds = (d: Day) => [startOfDay(d, tz), startOfDay(addDays(d, 1), tz)] as const;
  const [todayMinutes, yesterdayMinutes, weekMinutes, recentCosts] = await Promise.all([
    minuteTotals(everything, ...dayBounds(today)),
    minuteTotals(everything, ...dayBounds(addDays(today, -1))),
    minuteTotals(everything, ...dayBounds(addDays(today, -7))),
    visible === null ? expenseTotalsByDay(shown, addDays(today, -7), today, null) : expenseTotalsForProjects(shown, addDays(today, -7), today, visible),
  ]);

  const todayData = buildToday({
    now,
    today,
    byMinute: {
      today: withExpenseMinutes(todayMinutes, recentCosts.get(today)) ?? todayMinutes,
      yesterday: withExpenseMinutes(yesterdayMinutes, recentCosts.get(addDays(today, -1))) ?? yesterdayMinutes,
      week: withExpenseMinutes(weekMinutes, recentCosts.get(addDays(today, -7))) ?? weekMinutes,
    },
    empty: !sync.connected,
    syncing: sync.syncing,
    settings,
  });

  // Rail: what partners are owed (every month so far, minus payouts), and the last payout recorded. A partner sees their own.
  const balances = [...owedBalances(runs, payouts).values()].filter((b) => !partnerView || b.partnerId === access.partnerId);
  const owedPartners = new Map<string, bigint>();
  for (const b of balances) owedPartners.set(b.partnerId, (owedPartners.get(b.partnerId) ?? 0n) + b.owed);
  const owing = [...owedPartners.values()].filter((v) => v !== 0n);
  const owed = owing.reduce((a, b) => a + b, 0n);
  const last = payouts[0];

  const current = { range: sp.range, from: sp.from, to: sp.to, g: sp.g, compare: sp.compare, project: sp.project };
  const url = (changes: Record<string, string | undefined>) => withParams("/", current, changes);

  return (
    <Full>
      <PageHeader title={copy.home.today} divider />

      <div className={styles.today}>
        <TodayBlock data={todayData} locale={locale} currency={workspace.baseCurrency} timeZone={tz} />
        <aside className={styles.rail} aria-label={copy.home.owed}>
          <RailItem
            label={copy.home.owed}
            tooltip={copy.tooltips.owed}
            href="/payouts"
            value={owedPartners.size > 0 ? money(owed) : null}
            caption={owedPartners.size > 0 && !partnerView ? (owing.length === 1 ? `1 ${copy.lexicon.partner.toLowerCase()}` : copy.home.partners(owing.length)) : null}
          />
          <RailItem
            label={copy.home.payouts}
            href="/payouts?tab=paid"
            value={last ? money(last.amount) : null}
            caption={last ? `${last.partnerName} · ${formatDate(noonUtc(parseIsoDay(last.paidAt) as Day), { locale, timeZone: "UTC", now })}` : null}
          />
          {micro ? (
            <RailItem
              label={copy.micro.toDeclare}
              tooltip={copy.tooltips.toDeclare}
              href={micro.status.toDeclare ? `/reports/declarations?period=${micro.status.toDeclare.period.key}` : "/reports/declarations"}
              value={micro.status.toDeclare ? money(micro.status.toDeclare.contributions) : null}
              caption={micro.status.toDeclare ? dueCaption(micro.status.toDeclare.period.dueOn, locale, now) : null}
            />
          ) : null}
        </aside>
      </div>

      <Section>
        <PageHeader title={copy.home.yourOverview} />
        <FilterRow
          afterTitle
          chips={
            <>
              <RangeChip range={page} locale={locale} path="/" params={current} />
              <FilterChip
                value={GRANULARITY_LABELS[shownGranularity]}
                active={shownGranularity}
                options={(Object.keys(GRANULARITY_LABELS) as ChosenGranularity[]).map((g) => ({ key: g, label: GRANULARITY_LABELS[g], href: url({ g }) }))}
              />
              <CompareChip mode={compare} hrefs={{ period: url({ compare: undefined }), year: url({ compare: "year" }), off: url({ compare: "off" }) }} />
              <FilterChip
                label={copy.filters.project}
                value={project?.name ?? copy.filters.all}
                active={projectId ?? "all"}
                options={[{ key: "all", label: copy.filters.all, href: url({ project: undefined }) }, ...projects.map((p) => ({ key: p.id, label: p.name, href: url({ project: p.id }) }))]}
              />
            </>
          }
          actions={
            partnerView ? null : (
              <>
                {/* Add and Edit (HOME-6) are V1 on the board. A partner's Home has neither (DESIGN.md §7). */}
                <Button icon="plus" disabled>
                  {copy.cards.add}
                </Button>
                <Button icon="settings" disabled>
                  {copy.cards.edit}
                </Button>
              </>
            )
          }
        />
        <CardGroup>
          {cards.map((card) => (
            <OverviewCard key={card.key} card={card} updated={card.empty ? null : updated} />
          ))}
          {micro?.status.thresholds.map((t) => (
            <ThresholdCard
              key={t.kind}
              title={thresholdTitle(t.kind)}
              tooltip={t.kind === "revenue_cap" ? copy.tooltips.revenueCap : copy.tooltips.vatThreshold}
              value={money(t.used)}
              caption={thresholdCaption(t, workspace.baseCurrency, locale)}
              ratio={Number(t.ratio.toFixed(4))}
              level={t.level}
            />
          ))}
        </CardGroup>
      </Section>
    </Full>
  );
}

function RailItem({ label, tooltip, href, value, caption }: { label: string; tooltip?: string; href: string; value: string | null; caption: string | null }) {
  return (
    <div className={styles.railItem}>
      <div className={styles.railHead}>
        <span className="t-label" title={tooltip}>
          {label}
        </span>
        <Link href={href} className="t-link">
          {copy.home.view}
        </Link>
      </div>
      <p className={`t-hero ${value === null ? "empty" : ""}`}>{value ?? EMPTY}</p>
      {caption ? <p className="t-meta">{caption}</p> : null}
    </div>
  );
}
