import type { Metadata } from "next";
import { APP_NAME, copy, lazy, names } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import type { Locale } from "@/lib/format";
import { getEntry, listConnections, listEntries, listProjects } from "@/lib/queries";
import { TRANSACTION_COLUMNS } from "@/ui/columns";
import { RangeChip, resolvePageRange } from "@/ui/RangeChip";
import { entryRows, withParams } from "@/ui/entries";
import { FilterChip } from "@/ui/FilterChip";
import { FilterRow, PageHeader, Table, Tabs } from "@/ui/Page";
import { EntryDrawer } from "./EntryDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.revenue.transactions} · ${APP_NAME}` };
}

const TABS = lazy(() => ([
  { key: "succeeded", label: copy.revenue.succeeded },
  { key: "refunded", label: copy.revenue.refunded },
  { key: "disputed", label: copy.revenue.disputed },
  { key: "all", label: copy.revenue.all },
] as const));

type Search = { tab?: string; range?: string; from?: string; to?: string; project?: string; source?: string; entry?: string };
type Props = { searchParams: Promise<Search> };

/** Revenue → Transactions (transactions): every money event, filtered by status, date, project and source. */
export default async function TransactionsPage({ searchParams }: Props) {
  const { workspace } = await requireCurrent();
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as (typeof TABS)[number]["key"]) : "succeeded";
  const current = { tab: sp.tab, range: sp.range, from: sp.from, to: sp.to, project: sp.project, source: sp.source };
  const url = (changes: Record<string, string | undefined>) => withParams("/revenue", current, changes);

  const [projects, connections, range] = await Promise.all([listProjects(workspace.id), listConnections(workspace.id), resolvePageRange(workspace, sp, "all")]);
  const projectId = projects.some((p) => p.id === sp.project) ? sp.project : undefined;
  const connectionId = connections.some((c) => c.id === sp.source) ? sp.source : undefined;
  const entries = await listEntries(workspace.id, { status: tab, projectId, connectionId, from: range.from, to: range.to });
  const open = sp.entry ? await getEntry(workspace.id, sp.entry) : null;

  return (
    <>
      <PageHeader title={copy.revenue.transactions} />
      <Tabs active={tab} tabs={TABS.map((t) => ({ key: t.key, label: t.label, href: url({ tab: t.key === "succeeded" ? undefined : t.key }) }))} />
      <FilterRow
        chips={
          <>
            <RangeChip range={range} locale={workspace.locale as Locale} path="/revenue" params={current} />
            <FilterChip
              label={copy.filters.project}
              value={projects.find((p) => p.id === projectId)?.name ?? copy.filters.all}
              active={projectId ?? "all"}
              options={[{ key: "all", label: copy.filters.all, href: url({ project: undefined }) }, ...projects.map((p) => ({ key: p.id, label: p.name, href: url({ project: p.id }) }))]}
            />
            <FilterChip
              label={copy.filters.source}
              value={connections.find((c) => c.id === connectionId)?.label ?? copy.filters.all}
              active={connectionId ?? "all"}
              options={[
                { key: "all", label: copy.filters.all, href: url({ source: undefined }) },
                ...connections.map((c) => ({ key: c.id, label: `${c.provider === "stripe" ? names.stripe : names.revenuecat} · ${c.label}`, href: url({ source: c.id }) })),
              ]}
            />
          </>
        }
      />
      <Table columns={TRANSACTION_COLUMNS} rows={entryRows(entries, workspace, (e) => url({ entry: e.id }))} />
      {open ? <EntryDrawer entry={open} workspace={workspace} projects={projects} closeHref={url({ entry: undefined })} readOnly={workspace.role !== "owner"} /> : null}
    </>
  );
}
