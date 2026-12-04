import type { Metadata } from "next";
import { APP_NAME, copy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { TRANSACTION_COLUMNS } from "@/ui/columns";
import { Chip, FilterRow, PageHeader, Table } from "@/ui/Page";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.revenue.subscriptions} · ${APP_NAME}` };
}

/** Revenue → Subscriptions. Rows arrive with REV-7 (V1); the layout is here now. */
export default async function SubscriptionsPage() {
  await requireCurrent();
  return (
    <>
      <PageHeader title={copy.revenue.subscriptions} />
      <FilterRow
        afterTitle
        chips={
          <>
            <Chip label={copy.filters.project} value={copy.filters.all} />
            <Chip label={copy.filters.source} value={copy.filters.all} />
          </>
        }
      />
      <Table columns={TRANSACTION_COLUMNS} rows={[]} />
    </>
  );
}
