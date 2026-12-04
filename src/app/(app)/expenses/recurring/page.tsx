import type { Metadata } from "next";
import { listRecurring } from "@/expenses/recurring";
import { noonUtc, parseIsoDay, type Day } from "@/lib/calendar";
import { APP_NAME, copy, lazy, proposed } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { occurrenceAmount } from "@/lib/recurrence";
import { ButtonLink } from "@/ui/Button";
import { withParams } from "@/ui/entries";
import { sentence } from "@/ui/Field";
import { Amount, PageHeader, Table, type Column } from "@/ui/Page";
import { RecurringDrawer } from "./RecurringDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.expenses.recurring} · ${APP_NAME}` };
}

const COLUMNS: Column[] = lazy(() => ([
  { key: "amount", label: copy.revenue.amount },
  { key: "repeat", label: copy.expenses.repeat },
  { key: "category", label: copy.expenses.category },
  { key: "project", label: copy.revenue.project },
  { key: "vendor", label: copy.expenses.vendor },
  { key: "date", label: copy.revenue.date },
]));

/** Expenses → Recurring (UF-23): templates that post on their own; DATE is the next posting. */
export default async function RecurringPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { workspace } = await requireCurrent();
  const { id } = await searchParams;
  const locale = workspace.locale as Locale;
  const rows = await listRecurring(workspace.id);
  const day = (iso: string) => formatDate(noonUtc(parseIsoDay(iso) as Day), { locale, timeZone: "UTC" });
  const repeat = (t: (typeof rows)[number]["template"]) =>
    `${t.cadence === "yearly" ? proposed.yearly : copy.filters.monthly}${t.amortize ? ` · ${copy.expenses.amortize}` : ""}`;
  const place = (r: (typeof rows)[number]) => r.projectName ?? (r.template.shared ? copy.expenses.shared : EMPTY);
  const open = rows.find((r) => r.template.id === id);

  return (
    <>
      <PageHeader
        title={copy.expenses.recurring}
        actions={
          workspace.role !== "owner" ? null : (
            <ButtonLink href="/expenses?expense=new" variant="primary" icon="plus">
              {copy.cards.add}
            </ButtonLink>
          )
        }
      />
      <Table
        selectable={false}
        columns={COLUMNS}
        rows={rows.map((r) => ({
          key: r.template.id,
          href: withParams("/expenses/recurring", {}, { id: r.template.id }),
          cells: [
            <Amount key="a" value={formatMoney(r.template.amount, r.template.currency, locale)} code={r.template.currency !== workspace.baseCurrency ? r.template.currency : null} />,
            repeat(r.template),
            r.template.category ?? <span className="empty">{EMPTY}</span>,
            place(r),
            r.template.vendor,
            day(r.template.nextDate),
          ],
        }))}
      />
      {open ? (
        <RecurringDrawer
          id={open.template.id}
          title={formatMoney(open.template.amount, open.template.currency, locale)}
          lines={[
            { key: copy.expenses.repeat, value: repeat(open.template) },
            ...(open.template.amortize
              ? [{ key: copy.filters.monthly, value: formatMoney(occurrenceAmount(open.template, open.template.posted), open.template.currency, locale) }]
              : []),
            { key: copy.filters.project, value: place(open) },
            { key: sentence(copy.expenses.paidBy), value: open.partnerName ?? workspace.name },
            { key: sentence(copy.expenses.vendor), value: open.template.vendor },
            { key: sentence(copy.expenses.category), value: open.template.category ?? EMPTY },
            { key: sentence(copy.revenue.date), value: day(open.template.nextDate) },
          ]}
          closeHref="/expenses/recurring"
          readOnly={workspace.role !== "owner"}
        />
      ) : null}
    </>
  );
}
