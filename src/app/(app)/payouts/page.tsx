import type { Metadata } from "next";
import { compareMonths, monthRange } from "@/engine";
import { dayIn, isoDay, noonUtc, parseIsoDay, type Day } from "@/lib/calendar";
import { APP_NAME, copy, lazy, proposed } from "@/lib/copy";
import { currentAccess } from "@/lib/access";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { allProjects } from "@/lib/queries";
import { listPayouts } from "@/payouts/store";
import { dueItems, payoutStatus, type ItemStatus } from "@/payouts/due";
import { currentMonth, runProjects } from "@/split/run";
import { monthShort } from "@/statements/month";
import { Badge, type BadgeVariant } from "@/ui/Badge";
import { ButtonLink } from "@/ui/Button";
import { PAYOUT_COLUMNS } from "@/ui/columns";
import { sentence } from "@/ui/Field";
import { Amount, Drawer, Lines, PageHeader, Table, Tabs, type Row } from "@/ui/Page";
import { Full } from "@/ui/shell/Sidebar";
import { RecordDrawer, type RecordChoice } from "./RecordDrawer";
import local from "./Payouts.module.css";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.shell.payouts} · ${APP_NAME}` };
}

const TABS = lazy(() => ([
  { key: "due", label: copy.payouts.due },
  { key: "paid", label: copy.payouts.paid },
  { key: "all", label: copy.revenue.all },
] as const));

const BADGES: Record<ItemStatus, { variant: BadgeVariant; label: string }> = lazy(() => ({
  due: { variant: "warning", label: copy.payouts.due },
  partial: { variant: "neutral", label: copy.payouts.partial },
  paid: { variant: "success", label: copy.payouts.paid },
}));

type Search = { tab?: string; record?: string; partner?: string; project?: string; period?: string; payout?: string };

/** Payouts (UF-29): what closed months owe each partner (Due), what was paid (Paid), both (All). */
export default async function PayoutsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace, access } = await currentAccess();
  // A partner sees what they're owed and were paid, on their projects (UF-33).
  const mine = <T extends { partnerId: string }>(list: T[]) => (access.partnerId === null && access.role !== "cofounder" ? list : list.filter((x) => x.partnerId === access.partnerId));
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as (typeof TABS)[number]["key"]) : "due";
  const locale = workspace.locale as Locale;
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const day = (iso: string) => formatDate(noonUtc(parseIsoDay(iso) as Day), { locale, timeZone: "UTC" });
  const owner = workspace.role === "owner";

  const projects = (await allProjects(workspace.id)).filter((p) => access.projectIds === null || access.projectIds.includes(p.id));
  const [runs, payouts] = await Promise.all([runProjects(workspace, projects), listPayouts(workspace.id).then(mine)]);
  const items = mine(dueItems(runs, payouts));
  const open = items.filter((i) => i.status !== "paid");

  const dueRows: Row[] = open.map((i) => ({
    key: `due-${i.partnerId}-${i.projectId}-${i.month}`,
    href: owner ? `/payouts?tab=${tab}&record=1&partner=${i.partnerId}&project=${i.projectId}&period=${i.month}` : undefined,
    cells: [
      i.partnerName,
      <Amount key="a" value={money(i.remaining)} />,
      monthShort(i.month, locale),
      i.projectName,
      <Badge key="s" variant={BADGES[i.status].variant}>
        {BADGES[i.status].label}
      </Badge>,
      <span key="d" className="empty">
        {EMPTY}
      </span>,
    ],
  }));
  const paidRows: Row[] = payouts.map((p) => {
    const status = payoutStatus(items, p);
    return {
      key: `paid-${p.id}`,
      href: `/payouts?tab=${tab}&payout=${p.id}`,
      cells: [
        p.partnerName,
        <Amount key="a" value={money(p.amount)} />,
        p.period ? monthShort(p.period, locale) : <span className="empty">{EMPTY}</span>,
        p.projectName ?? EMPTY,
        <Badge key="s" variant={BADGES[status].variant}>
          {BADGES[status].label}
        </Badge>,
        day(p.paidAt),
      ],
    };
  });
  const rows = tab === "due" ? dueRows : tab === "paid" ? paidRows : [...dueRows, ...paidRows];

  let drawer = null;
  if (owner && sp.record) {
    const month = currentMonth(workspace);
    const choices: RecordChoice[] = [];
    const byPartner = new Map<string, RecordChoice>();
    for (const run of runs.values()) {
      for (const p of run.partners) {
        let c = byPartner.get(p.partner.id);
        if (!c) {
          c = { partnerId: p.partner.id, partnerName: p.partner.name, projects: [] };
          byPartner.set(p.partner.id, c);
          choices.push(c);
        }
        const months = compareMonths(run.settings.startMonth, month) <= 0 ? monthRange(run.settings.startMonth, month).reverse() : [month];
        c.projects.push({
          id: run.project.id,
          name: run.project.name,
          months: months.map((m) => ({ month: m, label: monthShort(m, locale), remaining: items.find((i) => i.partnerId === p.partner.id && i.projectId === run.project.id && i.month === m)?.remaining ?? 0n })),
        });
      }
    }
    choices.sort((a, b) => a.partnerName.localeCompare(b.partnerName));
    const initial = sp.partner && sp.project ? { partnerId: sp.partner, projectId: sp.project, period: sp.period ?? "" } : null;
    drawer = (
      <RecordDrawer
        choices={choices}
        initial={initial}
        methods={[...new Set(payouts.map((p) => p.method).filter((m): m is string => Boolean(m)))]}
        today={isoDay(dayIn(new Date(), workspace.timezone))}
        locale={locale}
        currency={workspace.baseCurrency}
        closeHref={`/payouts${tab === "due" ? "" : `?tab=${tab}`}`}
        invoice={workspace.regime === "micro_fr"}
      />
    );
  } else if (sp.payout) {
    const p = payouts.find((x) => x.id === sp.payout);
    if (p) {
      drawer = (
        <Drawer title={money(p.amount)} closeHref={`/payouts${tab === "due" ? "" : `?tab=${tab}`}`}>
          <Lines
            items={[
              { key: copy.lexicon.partner, value: p.partnerName },
              { key: copy.filters.project, value: p.projectName ?? EMPTY },
              { key: sentence(copy.payouts.period), value: p.period ? monthShort(p.period, locale) : EMPTY },
              { key: sentence(copy.revenue.date), value: day(p.paidAt) },
              { key: copy.payouts.method, value: p.method ?? EMPTY },
              {
                key: workspace.regime === "micro_fr" ? copy.micro.invoice : copy.payouts.proof,
                value: p.proofId ? (
                  <a href={`/api/files/${p.proofId}`} target="_blank" rel="noreferrer" className="t-link">
                    {p.proofName ?? copy.payouts.proof}
                  </a>
                ) : (
                  EMPTY
                ),
              },
              ...(p.note ? [{ key: proposed.note, value: p.note }] : []),
            ]}
          />
        </Drawer>
      );
    }
  }

  return (
    <Full>
      <PageHeader
        title={copy.shell.payouts}
        actions={
          owner ? (
            <ButtonLink href={`/payouts?${tab === "due" ? "" : `tab=${tab}&`}record=1`} variant="primary">
              {copy.payouts.record}
            </ButtonLink>
          ) : null
        }
      />
      <Tabs active={tab} tabs={TABS.map((t) => ({ key: t.key, label: t.label, href: t.key === "due" ? "/payouts" : `/payouts?tab=${t.key}` }))} />
      <Table
        columns={PAYOUT_COLUMNS}
        rows={rows}
        selectable={false}
        empty={
          <span className={local.empty}>
            <span>{copy.payouts.noPayouts}</span>
            {owner ? (
              <ButtonLink href={`/payouts?${tab === "due" ? "" : `tab=${tab}&`}record=1`}>{copy.payouts.record}</ButtonLink>
            ) : null}
          </span>
        }
      />
      {drawer}
    </Full>
  );
}
