import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { dayIn, noonUtc, type Day } from "@/lib/calendar";
import { APP_NAME, copy, names } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { formatDate, formatDateRange, formatMoney, minorToDecimal, type Locale } from "@/lib/format";
import { storePayments } from "@/micro/payments";
import { monthShort } from "@/statements/month";
import { Badge } from "@/ui/Badge";
import { sentence } from "@/ui/Field";
import { Amount, Drawer, Lines, PageHeader, Table, type Row } from "@/ui/Page";
import { ReceiveForm } from "./ReceiveForm";
import { tracksReceipts } from "@/lib/basis";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.micro.expected} · ${APP_NAME}` };
}

type Search = { store?: string; period?: string };

/** Revenue → Expected (UF-40, counting by received date): each store month's payment, expected until marked received. */
export default async function ExpectedPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace } = await requireCurrent();
  if (!tracksReceipts(workspace)) notFound();
  const sp = await searchParams;
  const locale = workspace.locale as Locale;
  const now = new Date();
  const today = dayIn(now, workspace.timezone);
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const day = (d: Day) => formatDate(noonUtc(d), { locale, timeZone: "UTC", now });
  const payments = await storePayments(workspace);
  const storeName = (s: string) => names.stores[s] ?? s;

  const rows: Row[] = payments.map((p) => ({
    key: `${p.store}|${p.month.key}`,
    href: `/revenue/expected?store=${p.store}&period=${p.month.key}`,
    selected: sp.store === p.store && sp.period === p.month.key,
    cells: [
      <Amount key="a" value={money(p.received?.amount ?? p.expected)} />,
      <Badge key="s" variant={p.received ? "success" : "neutral"}>
        {p.received ? copy.micro.received : copy.micro.expected}
      </Badge>,
      monthShort(p.month.key, locale),
      storeName(p.store),
      day(p.received?.on ?? p.month.expectedOn),
    ],
  }));

  let drawer = null;
  const open = payments.find((p) => p.store === sp.store && p.month.key === sp.period);
  if (open) {
    const gap = open.received ? open.received.amount - open.expected : 0n;
    drawer = (
      <Drawer title={`${storeName(open.store)} · ${monthShort(open.month.key, locale)}`} closeHref="/revenue/expected">
        <Lines
          items={[
            { key: sentence(copy.payouts.period), value: formatDateRange(noonUtc(open.month.start), noonUtc(open.month.end), { locale, timeZone: "UTC", now }) },
            { key: copy.micro.expected, value: `${money(open.expected)} · ${day(open.month.expectedOn)}` },
            ...(open.received
              ? [
                  { key: copy.micro.received, value: `${money(open.received.amount)} · ${day(open.received.on)}` },
                  ...(gap !== 0n ? [{ key: copy.reports.adjustment, value: money(gap) }] : []),
                ]
              : []),
          ]}
        />
        {workspace.role === "owner" ? (
          <ReceiveForm
            done={open.received !== null}
            store={open.store}
            period={open.month.key}
            expected={minorToDecimal(open.expected, workspace.baseCurrency)}
            on={open.month.expectedOn < today ? open.month.expectedOn : today}
            today={today}
            locale={locale}
            closeHref="/revenue/expected"
          />
        ) : null}
      </Drawer>
    );
  }

  return (
    <>
      <PageHeader title={copy.micro.expected} />
      <Table
        selectable={false}
        columns={[
          { key: "amount", label: copy.revenue.amount },
          { key: "status", label: copy.revenue.status },
          { key: "period", label: copy.payouts.period },
          { key: "source", label: copy.revenue.source },
          { key: "date", label: copy.revenue.date },
        ]}
        rows={rows}
      />
      {drawer}
    </>
  );
}
