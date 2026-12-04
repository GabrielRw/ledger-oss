import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { db, schema } from "@/db";
import type { Project } from "@/db/schema";
import { addMonths, compareMonths, INITIAL_STATE, monthRange, ruleFormula, type MonthKey, type PercentBasis } from "@/engine";
import { listExpenses } from "@/expenses/store";
import { GRANULARITY_LABELS, type ChosenGranularity } from "@/lib/buckets";
import { APP_NAME, copy, lazy, proposed } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY, formatMoney, type Locale } from "@/lib/format";
import { loadOverview } from "@/lib/overview";
import { rangeLabel, type DateRange } from "@/lib/ranges";
import type { WorkspaceWithRole } from "@/lib/workspace";
import { allProjects, listEntries, listProjects } from "@/lib/queries";
import { listPartners } from "@/partners/store";
import { listPayouts } from "@/payouts/store";
import { owedBalances } from "@/payouts/due";
import { getProject } from "@/projects/store";
import { splitByMonth } from "@/split/by-month";
import { closedMonths } from "@/split/locks";
import { monthOfDay } from "@/split/months";
import { currentMonth, monthRow, partnerTotal, runProject, type ProjectRun } from "@/split/run";
import { isSubtotal, monthSteps, rateTenths, type Step } from "@/split/steps";
import { monthShort, monthTitle } from "@/statements/month";
import { Badge } from "@/ui/Badge";
import { ButtonLink } from "@/ui/Button";
import { EXPENSE_COLUMNS, TRANSACTION_COLUMNS } from "@/ui/columns";
import { entryRows, withParams } from "@/ui/entries";
import { FilterChip } from "@/ui/FilterChip";
import { Amount, CardGroup, Drawer, FilterRow, Lines, PageHeader, Table, Tabs } from "@/ui/Page";
import type { PageRange } from "@/ui/RangeChip";
import { RangeChip } from "@/ui/RangeChip";
import { Full } from "@/ui/shell/Sidebar";
import { CompareChip } from "../../_home/CompareChip";
import { OverviewCard } from "../../_home/OverviewCard";
import { expenseDate } from "../../expenses/ExpensesTable";
import { AddPartnerDrawer } from "./AddPartnerDrawer";
import { RuleDrawer } from "./RuleDrawer";
import { SettingsTab } from "./SettingsTab";
import local from "./Project.module.css";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.projects.overview} · ${APP_NAME}` };
}

const TABS = ["transactions", "expenses", "split", "settings"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = lazy(() => ({
  transactions: copy.revenue.transactions,
  expenses: copy.shell.expenses,
  split: copy.projects.splitTab,
  settings: copy.projects.settings,
}));

type Search = { tab?: string; range?: string; from?: string; to?: string; g?: string; compare?: string; partner?: string; add?: string; month?: string };

/** A project (DESIGN.md §7): title, overview cards, then Transactions · Expenses · Split · Settings. */
export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { workspace } = await requireCurrent();
  const { id } = await params;
  const sp = await searchParams;
  const project = await getProject(workspace.id, id);
  if (!project) notFound();
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "transactions";
  const locale = workspace.locale as Locale;
  const owner = workspace.role === "owner";
  const path = `/projects/${project.id}`;
  const current = { tab: sp.tab, range: sp.range, from: sp.from, to: sp.to, g: sp.g, compare: sp.compare };
  const url = (changes: Record<string, string | undefined>) => withParams(path, current, changes);

  const every = await allProjects(workspace.id);
  const overview = await loadOverview(workspace, every, project, sp, "mtd");
  const { page, compare, cards, updated, shownGranularity } = overview;

  return (
    <Full>
      <PageHeader
        title={project.name}
        actions={
          tab === "split" && owner ? (
            <ButtonLink href={url({ add: "1", partner: undefined })} variant="primary" icon="plus">
              {copy.split.addPartner}
            </ButtonLink>
          ) : null
        }
      />
      <FilterRow
        chips={
          <>
            <RangeChip range={page} locale={locale} path={path} params={current} />
            <FilterChip
              value={GRANULARITY_LABELS[shownGranularity]}
              active={shownGranularity}
              options={(Object.keys(GRANULARITY_LABELS) as ChosenGranularity[]).map((g) => ({ key: g, label: GRANULARITY_LABELS[g], href: url({ g }) }))}
            />
            <CompareChip mode={compare} hrefs={{ period: url({ compare: undefined }), year: url({ compare: "year" }), off: url({ compare: "off" }) }} />
          </>
        }
      />
      <CardGroup>
        {cards.map((card) => (
          <OverviewCard key={card.key} card={card} updated={card.empty ? null : updated} />
        ))}
      </CardGroup>
      <Tabs
        active={tab}
        tabs={TABS.map((t) => ({ key: t, label: TAB_LABELS[t], href: withParams(path, { range: sp.range, from: sp.from, to: sp.to }, { tab: t === "transactions" ? undefined : t }) }))}
      />

      {tab === "transactions" ? (
        <Table
          columns={TRANSACTION_COLUMNS}
          rows={entryRows(
            await listEntries(workspace.id, { status: "all", projectId: project.id, from: page.from, to: page.to }),
            workspace,
            (e) => `/revenue?tab=all&project=${project.id}&entry=${e.id}`,
          )}
          selectable={false}
        />
      ) : null}

      {tab === "expenses" ? (
        <ProjectExpenses
          workspaceId={workspace.id}
          projectId={project.id}
          workspace={{ name: workspace.name, baseCurrency: workspace.baseCurrency, locale }}
          range={page.range.preset === "all" ? null : page.range}
        />
      ) : null}

      {tab === "split" ? <SplitTab workspace={workspace} project={project} sp={sp} url={url} page={page} /> : null}

      {tab === "settings" && owner ? <SettingsSection workspace={workspace} project={project} /> : null}
    </Full>
  );
}

type TabProps = { workspace: WorkspaceWithRole; project: Project };

async function SplitTab({ workspace, project, sp, url, page }: TabProps & { sp: Search; url: (changes: Record<string, string | undefined>) => string; page: PageRange }) {
  const locale = workspace.locale as Locale;
  const owner = workspace.role === "owner";
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const run = await runProject(workspace, project);
  const month = currentMonth(workspace);
  const row = monthRow(run, month);
  const payouts = await listPayouts(workspace.id, { projectId: project.id });
  const balances = owedBalances(new Map([[project.id, run]]), payouts);
  const ruleOf = (partnerId: string) => {
    const v = run.versions.filter((x) => x.partnerId === partnerId && compareMonths(x.effectiveFrom, month) <= 0).sort((a, b) => compareMonths(b.effectiveFrom, a.effectiveFrom))[0];
    return v ?? null;
  };
  const over = row?.result?.over ?? false;
  const rows = [
    ...run.partners.map((p) => {
      const v = ruleOf(p.partner.id);
      return {
        key: p.partner.id,
        href: owner ? url({ partner: p.partner.id, add: undefined }) : undefined,
        cells: [
          <span key="n" style={{ fontWeight: 600, color: "var(--text-title)" }}>
            {p.partner.name}
          </span>,
          v ? (
            <code key="r" className={local.rule}>
              {ruleFormula(v.rule)}
            </code>
          ) : (
            <span key="r" className="empty">
              {EMPTY}
            </span>
          ),
          <span key="t" className={local.cells}>
            <Amount value={money(partnerTotal(row, p.partner.id))} />
            {over && v ? <Badge variant="danger">{copy.split.over}</Badge> : null}
          </span>,
          <Amount key="o" value={money(balances.get(`${p.partner.id}|${project.id}`)?.owed ?? 0n)} />,
        ],
      };
    }),
    {
      key: "owner",
      cells: [
        <span key="n" style={{ fontWeight: 600, color: "var(--text-title)" }}>
          {proposed.you}
        </span>,
        <span key="r" className="empty">
          {EMPTY}
        </span>,
        row?.result ? (
          // Micro mode: URSSAF is the owner's alone, so their month is after contributions.
          <Amount key="t" value={money(row.result.owner - (run.settings.micro ? (row.figures.contributions ?? 0n) : 0n))} />
        ) : (
          <span key="t" className="empty">
            {EMPTY}
          </span>
        ),
        <span key="o" className="empty">
          {EMPTY}
        </span>,
      ],
    },
  ];

  let drawer = null;
  const open = run.partners.find((p) => p.partner.id === sp.partner);
  if (owner && open) {
    const index = run.months.findIndex((m) => m.month === month);
    const start = Math.max(0, index - 11);
    const window = run.months.slice(start, index + 1);
    const before = start > 0 ? (run.months[start - 1]?.result?.state ?? INITIAL_STATE) : INITIAL_STATE;
    const closed = await closedMonths(workspace.id);
    const choices = monthRange(run.settings.startMonth, addMonths(month, 3)).filter((m) => !closed.has(m));
    const v = ruleOf(open.partner.id);
    drawer = (
      <RuleDrawer
        projectId={project.id}
        partner={{ id: open.partner.id, name: open.partner.name, position: open.position }}
        settings={run.settings}
        window={window.map((m) => ({ month: m.month, figures: m.figures, closed: m.closed }))}
        initial={before}
        versions={run.versions.map(({ id, partnerId, position, effectiveFrom, effectiveTo, rule }) => ({ id, partnerId, position, effectiveFrom, effectiveTo: effectiveTo ?? null, rule }))}
        current={v ? { rule: v.rule, effectiveFrom: v.effectiveFrom } : null}
        months={choices.length > 0 ? choices : [month]}
        thisMonth={month as MonthKey}
        locale={locale}
        currency={workspace.baseCurrency}
        closeHref={url({ partner: undefined })}
      />
    );
  } else if (sp.month && run.months.some((m) => m.month === sp.month)) {
    drawer = <MonthStepsDrawer workspace={workspace} run={run} month={sp.month as MonthKey} closeHref={url({ month: undefined })} />;
  } else if (owner && sp.add) {
    const all = await listPartners(workspace.id);
    const on = new Set(run.partners.map((p) => p.partner.id));
    drawer = <AddPartnerDrawer projectId={project.id} others={all.filter((p) => !on.has(p.id)).map((p) => ({ id: p.id, name: p.name }))} closeHref={url({ add: undefined })} />;
  }

  return (
    <>
      <Table
        selectable={false}
        columns={[
          { key: "partner", label: copy.split.partner },
          { key: "rule", label: copy.split.rule },
          { key: "month", label: copy.split.thisMonthHeader },
          { key: "owed", label: copy.split.owed },
        ]}
        rows={rows}
      />
      <ByMonthTable workspace={workspace} run={run} page={page} url={url} />
      {drawer}
    </>
  );
}

/** Per month of the page's range, widened to whole months: what the project made, then where its profit went. A row opens the month's steps. */
function ByMonthTable({ workspace, run, page, url }: { workspace: WorkspaceWithRole; run: ProjectRun; page: PageRange; url: (changes: Record<string, string | undefined>) => string }) {
  const locale = workspace.locale as Locale;
  const money = (x: bigint | null) => (x === null ? <span className="empty">{EMPTY}</span> : <Amount value={formatMoney(x, workspace.baseCurrency, locale)} />);
  const { rows, total } = splitByMonth(run, monthOfDay(page.range.start), monthOfDay(page.range.end));
  const micro = run.settings.micro;
  const people = (r: { partners: Map<string, bigint> | null; contributions: bigint; owner: bigint | null }) => [
    ...run.partners.map((p) => money(r.partners?.get(p.partner.id) ?? null)),
    ...(micro ? [money(r.contributions)] : []),
    money(r.owner),
  ];
  const bar = (r: { profit: bigint; partners: Map<string, bigint> | null; contributions: bigint; owner: bigint | null }) => {
    const partners = [...(r.partners?.values() ?? [])].reduce((a, b) => a + b, 0n);
    const parts = [
      { key: "partners", amount: partners, label: run.partners.map((p) => p.partner.name).join(", "), color: "var(--chart-line)" },
      ...(micro ? [{ key: "urssaf", amount: r.contributions, label: "URSSAF", color: "var(--chart-compare)" }] : []),
      { key: "owner", amount: r.owner ?? 0n, label: proposed.you, color: "var(--accent)" },
    ].filter((x) => x.amount > 0n || x.key === "owner");
    // Parts of a whole only when there is one: a loss month, or a share below zero, gets no bar.
    if (r.owner === null || r.profit <= 0n || parts.some((x) => x.amount < 0n) || r.partners === null) return <span className="empty">{EMPTY}</span>;
    const pct = (x: bigint) => Number((x * 1000n) / r.profit) / 10;
    const title = parts.map((x) => `${x.label} ${Math.round(pct(x.amount))}%`).join(" · ");
    return (
      <span className={local.bar} title={title} aria-label={title} role="img">
        {parts.map((x) => (
          <span key={x.key} style={{ width: `${pct(x.amount)}%`, background: x.color }} />
        ))}
      </span>
    );
  };
  const bold = (cell: ReactNode, key: string) => (
    <span key={key} style={{ fontWeight: 600, color: "var(--text-title)" }}>
      {cell}
    </span>
  );
  const shares = run.partners.length + (micro ? 1 : 0) + 2;
  return (
    <div className={local.byMonth}>
      <Table
        selectable={false}
        groups={[
          { label: "", span: 1 },
          { label: copy.split.made(run.project.name), span: 3 },
          { label: copy.split.whereProfitGoes, span: shares },
        ]}
        columns={[
          { key: "period", label: copy.split.period },
          { key: "gross", label: copy.split.gross },
          { key: "net", label: copy.split.net },
          { key: "profit", label: copy.split.profit },
          ...run.partners.map((p) => ({ key: p.partner.id, label: p.partner.name.toUpperCase() })),
          ...(micro ? [{ key: "urssaf", label: copy.split.urssafYou }] : []),
          { key: "owner", label: copy.split.youKeep },
          { key: "bar", label: "" },
        ]}
        rows={
          rows.length === 0
            ? []
            : [
                {
                  key: "total",
                  cells: [
                    ...[rangeLabel(page.range, locale, page.today), money(total.gross), money(total.net), money(total.profit), ...people(total)].map((c, i) => bold(c, String(i))),
                    <span key="bar">{bar(total)}</span>,
                  ],
                },
                ...rows.map((r) => ({
                  key: r.month,
                  href: url({ month: r.month, partner: undefined, add: undefined }),
                  cells: [monthShort(r.month, locale), money(r.gross), money(r.net), money(r.profit), ...people(r), <span key="bar">{bar(r)}</span>],
                })),
              ]
        }
      />
    </div>
  );
}

const BASIS_WORDS: Record<PercentBasis, string> = lazy(() => ({ profit: copy.home.profit, net: copy.home.netVolume, gross: copy.home.grossVolume }));

/** A month's row, opened: from what customers paid to what the owner keeps, each step signed (src/split/steps.ts). */
function MonthStepsDrawer({ workspace, run, month, closeHref }: { workspace: WorkspaceWithRole; run: ProjectRun; month: MonthKey; closeHref: string }) {
  const locale = workspace.locale as Locale;
  const row = run.months.find((m) => m.month === month);
  if (!row) return null;
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const signed = (x: bigint) => (x > 0n ? `+${money(x)}` : money(x));
  const ruleOf = (partnerId: string) => {
    const v = run.versions
      .filter((x) => x.partnerId === partnerId && compareMonths(x.effectiveFrom, month) <= 0 && (!x.effectiveTo || compareMonths(x.effectiveTo, month) >= 0))
      .sort((a, b) => compareMonths(b.effectiveFrom, a.effectiveFrom))[0];
    if (!v) return null;
    return v.rule.type === "percent" ? copy.split.percentOf(v.rule.percent, BASIS_WORDS[v.rule.basis].toLowerCase()) : ruleFormula(v.rule);
  };
  const urssaf = () => {
    const received = row.figures.received ?? 0n;
    const tenths = rateTenths(row.figures.contributions ?? 0n, received);
    if (tenths === null) return copy.micro.contributions;
    const rate = `${(Number(tenths) / 10).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    return copy.split.yourUrssaf(rate, money(received));
  };
  const label = (step: Step): string => {
    switch (step.kind) {
      case "gross":
        return copy.split.customersPaid;
      case "refunds":
        return copy.cards.refunds;
      case "fees":
        return copy.cards.fees;
      case "taxes":
        return proposed.tax;
      case "net":
        return copy.split.youReceive;
      case "expenses":
        return copy.shell.expenses;
      case "profit":
        return copy.home.profit;
      case "partnerPaid":
        return copy.split.paidByPartners;
      case "partner": {
        const name = run.partners.find((p) => p.partner.id === step.partnerId)?.partner.name ?? "";
        const rule = ruleOf(step.partnerId);
        return rule ? copy.split.shareOf(name, rule) : name;
      }
      case "contributions":
        return urssaf();
      case "keep":
        return copy.split.keep;
    }
  };
  return (
    <Drawer title={monthTitle(month, locale)} closeHref={closeHref}>
      <Lines
        items={monthSteps(run, row).map((step) => {
          const sub = isSubtotal(step);
          const words = label(step);
          return {
            key: words,
            value: sub ? <strong className={local.subtotal}>{money(step.amount)}</strong> : <span className={local.step}>{signed(step.amount)}</span>,
          };
        })}
      />
    </Drawer>
  );
}

async function SettingsSection({ workspace, project }: TabProps) {
  const locale = workspace.locale as Locale;
  const [projects, sources] = await Promise.all([
    listProjects(workspace.id),
    db
      .select({ id: schema.source.id, name: schema.source.name, projectId: schema.source.projectId, provider: schema.connection.provider, connection: schema.connection.label })
      .from(schema.source)
      .innerJoin(schema.connection, eq(schema.source.connectionId, schema.connection.id))
      .where(eq(schema.source.workspaceId, workspace.id))
      .orderBy(schema.connection.label, schema.source.name),
  ]);
  return (
    <SettingsTab
      project={{
        id: project.id,
        name: project.name,
        icon: project.icon,
        startDate: project.startDate,
        lossRule: project.lossRule,
        reimburseFirst: project.reimburseFirst,
        activity: project.activity,
      }}
      micro={workspace.regime === "micro_fr" ? { defaultActivity: workspace.activity } : null}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
      sources={sources}
      locale={locale}
    />
  );
}

async function ProjectExpenses({
  workspaceId,
  projectId,
  workspace,
  range,
}: {
  workspaceId: string;
  projectId: string;
  workspace: { name: string; baseCurrency: string; locale: Locale };
  range: DateRange | null;
}) {
  const rows = await listExpenses(workspaceId, { projectId, from: range?.start ?? null, to: range?.end ?? null });
  return (
    <Table
      columns={EXPENSE_COLUMNS}
      selectable={false}
      rows={rows.map((e) => ({
        key: e.id,
        href: `/expenses?expense=${e.id}`,
        cells: [
          <Amount key="a" value={formatMoney(e.amount, e.currency, workspace.locale)} code={e.currency !== workspace.baseCurrency ? e.currency : null} />,
          e.category ?? <span className="empty">{EMPTY}</span>,
          e.projectName ?? EMPTY,
          e.partnerName ?? workspace.name,
          e.vendor,
          expenseDate(e.date, workspace.locale),
        ],
      }))}
    />
  );
}
