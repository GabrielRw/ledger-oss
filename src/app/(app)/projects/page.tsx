import type { Metadata } from "next";
import { dayIn, isoDay } from "@/lib/calendar";
import { APP_NAME, copy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY, formatMoney, type Locale } from "@/lib/format";
import { listProjects } from "@/lib/queries";
import { currentMonth, monthRow, runProjects } from "@/split/run";
import { splitSummary } from "@/split/summary";
import { ButtonLink } from "@/ui/Button";
import { PROJECT_COLUMNS } from "@/ui/columns";
import { Amount, PageHeader, Table } from "@/ui/Page";
import { ProjectMark, markStyles } from "@/ui/ProjectMark";
import { Full } from "@/ui/shell/Sidebar";
import { NewProjectDrawer } from "./NewProjectDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.shell.projects} · ${APP_NAME}` };
}

/** Projects: NAME · MRR · NET · PROFIT · SPLIT for this month (DESIGN.md §7). New opens UF-09. */
export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { workspace } = await requireCurrent();
  const sp = await searchParams;
  const projects = await listProjects(workspace.id);
  const runs = await runProjects(workspace, projects);
  const month = currentMonth(workspace);
  const locale = workspace.locale as Locale;
  const money = (x: bigint) => <Amount value={formatMoney(x, workspace.baseCurrency, locale)} />;
  const owner = workspace.role === "owner";

  return (
    <Full>
      <PageHeader
        title={copy.shell.projects}
        actions={
          owner ? (
            <ButtonLink href="/projects?new=1" variant="primary" icon="plus">
              {copy.projects.new}
            </ButtonLink>
          ) : null
        }
      />
      <Table
        columns={PROJECT_COLUMNS}
        selectable={false}
        rows={projects.map((p) => {
          const run = runs.get(p.id);
          const row = run ? monthRow(run, month) : null;
          return {
            key: p.id,
            href: `/projects/${p.id}`,
            cells: [
              <span key="n" className={markStyles.name}>
                <ProjectMark name={p.name} icon={p.icon} />
                <span style={{ fontWeight: 600, color: "var(--text-title)" }}>{p.name}</span>
              </span>,
              row ? money(row.figures.mrr) : <span className="empty">{EMPTY}</span>,
              row?.result ? money(row.result.net) : <span className="empty">{EMPTY}</span>,
              row?.result ? money(row.result.profit) : <span className="empty">{EMPTY}</span>,
              run ? splitSummary(run, month) : EMPTY,
            ],
          };
        })}
      />
      {owner && sp.new ? <NewProjectDrawer today={isoDay(dayIn(new Date(), workspace.timezone))} locale={locale} /> : null}
    </Full>
  );
}
