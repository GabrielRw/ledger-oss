import type { Metadata } from "next";
import { listRules } from "@/expenses/rules";
import { APP_NAME, copy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { EMPTY } from "@/lib/format";
import { listProjects } from "@/lib/queries";
import { ButtonLink } from "@/ui/Button";
import { PageHeader, Table } from "@/ui/Page";
import { RuleDrawer } from "./RuleDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.expenses.rules} · ${APP_NAME}` };
}

/** Expenses → Rules (UF-24): vendor → project and category, saved from Import with Always or added here. */
export default async function RulesPage({ searchParams }: { searchParams: Promise<{ rule?: string }> }) {
  const { workspace } = await requireCurrent();
  const { rule } = await searchParams;
  const readOnly = workspace.role !== "owner";
  const [rules, projects] = await Promise.all([listRules(workspace.id), listProjects(workspace.id)]);
  const open = rules.find((r) => r.id === rule);
  const targetOf = (r: (typeof rules)[number]) => r.projectId ?? (r.shared ? "shared" : "");

  return (
    <>
      <PageHeader
        title={copy.expenses.rules}
        actions={
          readOnly ? null : (
            <ButtonLink href="/expenses/rules?rule=new" variant="primary" icon="plus">
              {copy.cards.add}
            </ButtonLink>
          )
        }
      />
      <Table
        selectable={false}
        columns={[
          { key: "vendor", label: copy.expenses.vendor },
          { key: "project", label: copy.revenue.project },
          { key: "category", label: copy.expenses.category },
        ]}
        rows={rules.map((r) => ({
          key: r.id,
          href: readOnly ? undefined : `/expenses/rules?rule=${r.id}`,
          cells: [r.match, r.projectName ?? (r.shared ? copy.expenses.shared : <span className="empty">{EMPTY}</span>), r.category ?? <span className="empty">{EMPTY}</span>],
        }))}
      />
      {!readOnly && (rule === "new" || open) ? (
        <RuleDrawer
          rule={open ? { id: open.id, match: open.match, target: targetOf(open), category: open.category } : null}
          projects={projects.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, name: p.name }))}
          closeHref="/expenses/rules"
        />
      ) : null}
    </>
  );
}
