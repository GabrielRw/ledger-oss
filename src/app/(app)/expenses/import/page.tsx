import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listRules } from "@/expenses/rules";
import { APP_NAME, copy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import type { Locale } from "@/lib/format";
import { listProjects } from "@/lib/queries";
import { CURRENCY_CHOICES } from "@/lib/workspace";
import { ImportWizard } from "./ImportWizard";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.expenses.import} · ${APP_NAME}` };
}

/** Expenses → Import (UF-24): a bank CSV, its columns, a preview with rules, then Import. */
export default async function ImportPage() {
  const { workspace } = await requireCurrent();
  if (workspace.role !== "owner") redirect("/expenses");
  const [projects, rules] = await Promise.all([listProjects(workspace.id), listRules(workspace.id)]);
  return (
    <ImportWizard
      workspace={{ baseCurrency: workspace.baseCurrency, locale: workspace.locale as Locale }}
      projects={projects.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, name: p.name }))}
      rules={rules.map((r) => ({ match: r.match, projectId: r.projectId, shared: r.shared, category: r.category }))}
      currencies={CURRENCY_CHOICES}
    />
  );
}
