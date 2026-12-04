import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dayIn, noonUtc, ymd } from "@/lib/calendar";
import { APP_NAME, copy, proposed } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { revenueLog, revenueLogYears } from "@/micro/revenue-log";
import { isMicro } from "@/micro/store";
import { ButtonLink } from "@/ui/Button";
import { FilterChip } from "@/ui/FilterChip";
import { Amount, FilterRow, PageHeader, Table, type Row } from "@/ui/Page";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.micro.revenueLog} · ${APP_NAME}` };
}

/** Reports → Revenue log (UF-43): every receipt of a year, by the day it was received; CSV or PDF. */
export default async function RevenueLogPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const { workspace } = await requireCurrent();
  if (!isMicro(workspace)) notFound();
  const sp = await searchParams;
  const locale = workspace.locale as Locale;
  const now = new Date();
  const thisYear = ymd(dayIn(now, workspace.timezone)).y;
  const years = await revenueLogYears(workspace, thisYear);
  const year = years.includes(Number(sp.year)) ? Number(sp.year) : thisYear;
  const receipts = await revenueLog(workspace, year);
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const exportable = workspace.role !== "cofounder";

  const rows: Row[] = [...receipts].reverse().map((r, i) => ({
    key: `${r.reference}-${i}`,
    cells: [
      formatDate(noonUtc(r.on), { locale, timeZone: "UTC", now }),
      r.payer ?? <span className="empty">{EMPTY}</span>,
      r.method,
      <Amount key="a" value={money(r.amount)} />,
    ],
  }));

  return (
    <>
      <PageHeader
        title={copy.micro.revenueLog}
        actions={
          exportable ? (
            <>
              <ButtonLink href={`/api/revenue-log?year=${year}&format=csv`} native>{proposed.csv}</ButtonLink>
              <ButtonLink href={`/api/revenue-log?year=${year}&format=pdf`} native>{proposed.pdf}</ButtonLink>
            </>
          ) : null
        }
      />
      <FilterRow
        afterTitle
        chips={<FilterChip value={String(year)} active={String(year)} options={years.map((y) => ({ key: String(y), label: String(y), href: `/reports/revenue-log?year=${y}` }))} />}
      />
      <Table
        selectable={false}
        columns={[
          { key: "date", label: copy.revenue.date },
          { key: "description", label: copy.revenue.description },
          { key: "source", label: copy.revenue.source },
          { key: "amount", label: copy.revenue.amount },
        ]}
        rows={rows}
      />
    </>
  );
}
