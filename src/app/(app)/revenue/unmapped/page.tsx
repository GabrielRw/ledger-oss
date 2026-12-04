import type { Metadata } from "next";
import { APP_NAME, copy, lazy, names } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import type { Locale } from "@/lib/format";
import { getEntry, listConnections, listEntries, listProjects } from "@/lib/queries";
import { withParams } from "@/ui/entries";
import { FilterChip } from "@/ui/FilterChip";
import { RangeChip, resolvePageRange } from "@/ui/RangeChip";
import { FilterRow, PageHeader } from "@/ui/Page";
import { EntryDrawer } from "../EntryDrawer";
import { UnmappedTable } from "./UnmappedTable";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.revenue.unmapped} · ${APP_NAME}` };
}

const COLUMNS = lazy(() => ([
  { key: "amount", label: copy.revenue.amount },
  { key: "status", label: copy.revenue.status },
  { key: "project", label: copy.revenue.project },
  { key: "source", label: copy.revenue.source },
  { key: "description", label: copy.revenue.description },
  { key: "date", label: copy.revenue.date },
]));

type Search = { range?: string; from?: string; to?: string; source?: string; entry?: string };

/** Revenue → Unmapped (UF-11): entries without a project; select, Assign, Always. */
export default async function UnmappedPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace } = await requireCurrent();
  const sp = await searchParams;
  const current = { range: sp.range, from: sp.from, to: sp.to, source: sp.source };
  const url = (changes: Record<string, string | undefined>) => withParams("/revenue/unmapped", current, changes);
  const [projects, connections, range] = await Promise.all([listProjects(workspace.id), listConnections(workspace.id), resolvePageRange(workspace, sp, "all")]);
  const connectionId = connections.some((c) => c.id === sp.source) ? sp.source : undefined;
  const entries = await listEntries(workspace.id, { status: "all", projectId: "unmapped", connectionId, from: range.from, to: range.to });
  const open = sp.entry ? await getEntry(workspace.id, sp.entry) : null;

  return (
    <>
      <PageHeader title={copy.revenue.unmapped} />
      <FilterRow
        afterTitle
        chips={
          <>
            <RangeChip range={range} locale={workspace.locale as Locale} path="/revenue/unmapped" params={current} />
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
      <UnmappedTable entries={entries} workspace={workspace} projects={projects} columns={COLUMNS} href={{ path: "/revenue/unmapped", current }} readOnly={workspace.role !== "owner"} />
      {open ? <EntryDrawer entry={open} workspace={workspace} projects={projects} closeHref={url({ entry: undefined })} readOnly={workspace.role !== "owner"} /> : null}
    </>
  );
}
