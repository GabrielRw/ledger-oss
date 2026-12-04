import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dayIn, noonUtc, type Day } from "@/lib/calendar";
import { APP_NAME, copy, lazy, names } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { formatDate, formatDateRange, formatMoney, minorToDecimal, type Locale } from "@/lib/format";
import { dueCaption } from "@/micro/alerts";
import { ACTIVITY_LABELS, periodLabel } from "@/micro/labels";
import { declarationPeriods } from "@/micro/periods";
import { periodFigures, type PeriodFigures } from "@/micro/status";
import { isMicro, loadMicro } from "@/micro/store";
import { Badge, type BadgeVariant } from "@/ui/Badge";
import { sentence } from "@/ui/Field";
import { Amount, Drawer, Lines, PageHeader, Table, type Row } from "@/ui/Page";
import { CopyAmount } from "./CopyAmount";
import { DeclareForm } from "./DeclareForm";
import local from "./Declarations.module.css";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.micro.declarations} · ${APP_NAME}` };
}

/** URSSAF's own site, where the owner declares; the app estimates, never files. */
const URSSAF_URL = "https://autoentrepreneur.urssaf.fr";

/** An amount as typed into a form: no symbol, no grouping, the locale's decimal mark. */
function plain(x: bigint, currency: string, locale: Locale): string {
  const d = minorToDecimal(x, currency);
  return locale === "fr-FR" ? d.replace(".", ",") : d;
}

type Status = "declared" | "due" | "open";
const BADGES: Record<Status, { variant: BadgeVariant; label: string }> = lazy(() => ({
  declared: { variant: "success", label: copy.micro.declared },
  due: { variant: "warning", label: copy.payouts.due },
  open: { variant: "neutral", label: copy.reports.open },
}));

const upper = (s: string) => s.toUpperCase();

/** Reports → Declarations (UF-41): each period's received revenue by activity, estimated contributions, due date. */
export default async function DeclarationsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { workspace } = await requireCurrent();
  if (!isMicro(workspace)) notFound();
  const sp = await searchParams;
  const locale = workspace.locale as Locale;
  const now = new Date();
  const today = dayIn(now, workspace.timezone);
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const micro = await loadMicro(workspace);
  const figures = (await periodFigures(workspace, micro, declarationPeriods(workspace, today))).reverse();
  const statusOf = (f: PeriodFigures): Status => (f.declaration ? "declared" : f.period.end < today ? "due" : "open");
  const day = (d: Day) => formatDate(noonUtc(d), { locale, timeZone: "UTC", now });

  const rows: Row[] = figures.map((f) => {
    const status = statusOf(f);
    return {
      key: f.period.key,
      href: `/reports/declarations?period=${f.period.key}`,
      selected: sp.period === f.period.key,
      cells: [
        <span key="p" className={local.period}>
          {periodLabel(f.period.key, locale)}
        </span>,
        <Badge key="s" variant={BADGES[status].variant}>
          {BADGES[status].label}
        </Badge>,
        <Amount key="r" value={money(f.received)} />,
        <Amount key="c" value={money(f.contributions)} />,
        day(f.period.dueOn),
      ],
    };
  });

  let drawer = null;
  const open = figures.find((f) => f.period.key === sp.period);
  if (open) {
    const status = statusOf(open);
    drawer = (
      <Drawer title={periodLabel(open.period.key, locale)} closeHref="/reports/declarations">
        <Lines
          items={[
            { key: sentence(copy.payouts.period), value: formatDateRange(noonUtc(open.period.start), noonUtc(open.period.end), { locale, timeZone: "UTC", now }) },
            { key: sentence(copy.revenue.status), value: <Badge variant={BADGES[status].variant}>{BADGES[status].label}</Badge> },
            { key: copy.micro.toDeclare, value: dueCaption(open.period.dueOn, locale, now) },
          ]}
        />
        <section aria-label={copy.micro.received} className={local.lines}>
          {(open.byActivity.length > 0 ? open.byActivity : [{ activity: workspace.activity, received: 0n, contributions: 0n }]).map((a) => (
            <div key={a.activity} className={local.line}>
              <span className="t-label">{ACTIVITY_LABELS[a.activity]}</span>
              <span className={local.amounts}>
                <span className="t-body">{money(a.received)}</span>
                <span className="t-meta">{`${copy.micro.contributions} ${money(a.contributions)}`}</span>
              </span>
              <CopyAmount value={plain(a.received, workspace.baseCurrency, locale)} label={ACTIVITY_LABELS[a.activity]} />
            </div>
          ))}
          <div className={local.line}>
            <span className="t-label">{copy.micro.contributions}</span>
            <span className={local.amounts}>
              <span className={local.total}>{money(open.contributions)}</span>
            </span>
            <a href={URSSAF_URL} target="_blank" rel="noreferrer" className="t-link">
              {names.urssaf}
            </a>
          </div>
        </section>
        {open.declaration ? (
          <Lines
            items={[
              { key: copy.micro.declared, value: formatDate(open.declaration.declaredAt, { locale, timeZone: workspace.timezone, now }) },
              { key: copy.payouts.paid, value: money(open.declaration.paid) },
            ]}
          />
        ) : null}
        {status !== "open" && workspace.role === "owner" ? (
          <DeclareForm period={open.period.key} paid={minorToDecimal(open.contributions, workspace.baseCurrency)} done={open.declaration !== null} />
        ) : null}
      </Drawer>
    );
  }

  return (
    <>
      <PageHeader title={copy.micro.declarations} />
      <Table
        selectable={false}
        columns={[
          { key: "period", label: copy.payouts.period },
          { key: "status", label: copy.revenue.status },
          { key: "received", label: upper(copy.micro.received) },
          { key: "contributions", label: upper(copy.micro.contributions) },
          { key: "date", label: copy.revenue.date },
        ]}
        rows={rows}
      />
      {drawer}
    </>
  );
}
