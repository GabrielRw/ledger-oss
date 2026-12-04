import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { db, schema } from "@/db";
import { listRules } from "@/expenses/rules";
import { fileNames, getExpense, listCategories, listExpenses, type ExpenseTab } from "@/expenses/store";
import type { AllocationMode } from "@/lib/allocation";
import { dayIn, isoDay } from "@/lib/calendar";
import { APP_NAME, copy, lazy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import type { Locale } from "@/lib/format";
import { listProjects } from "@/lib/queries";
import { listPartners } from "@/partners/store";
import { CURRENCY_CHOICES } from "@/lib/workspace";
import { ButtonLink } from "@/ui/Button";
import { EXPENSE_COLUMNS } from "@/ui/columns";
import { withParams } from "@/ui/entries";
import { FilterChip } from "@/ui/FilterChip";
import { FilterRow, PageHeader, Tabs } from "@/ui/Page";
import { RangeChip, resolvePageRange } from "@/ui/RangeChip";
import { ExpenseDrawer, type DrawerExpense } from "./ExpenseDrawer";
import { ExpensesTable } from "./ExpensesTable";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.shell.expenses} · ${APP_NAME}` };
}

const TABS = lazy(() => ([
  { key: "all", label: copy.revenue.all },
  { key: "shared", label: copy.expenses.shared },
  { key: "unassigned", label: copy.expenses.unassigned },
] as const));

type Search = { tab?: string; range?: string; from?: string; to?: string; project?: string; expense?: string };

/** Expenses (Payments-page pattern, UF-22): every cost, by project, Shared or Unassigned. */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace } = await requireCurrent();
  const sp = await searchParams;
  const tab: ExpenseTab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as ExpenseTab) : "all";
  const current = { tab: sp.tab, range: sp.range, from: sp.from, to: sp.to, project: sp.project };
  const url = (changes: Record<string, string | undefined>) => withParams("/expenses", current, changes);
  const locale = workspace.locale as Locale;
  const readOnly = workspace.role !== "owner";

  const [projects, range] = await Promise.all([listProjects(workspace.id), resolvePageRange(workspace, sp, "all")]);
  const projectId = projects.find((p) => p.id === sp.project)?.id ?? null;
  const all = range.range.preset === "all";
  const expenses = await listExpenses(workspace.id, { tab, projectId, from: all ? null : range.range.start, to: all ? null : range.range.end });

  const drawerOpen = sp.expense !== undefined;
  const [partners, categories, rules, open] = drawerOpen
    ? await Promise.all([listPartners(workspace.id), listCategories(workspace.id), listRules(workspace.id), sp.expense && sp.expense !== "new" ? getExpense(workspace.id, sp.expense) : null])
    : [[], [], [], null];

  let drawer: DrawerExpense | null = null;
  if (open) {
    const names = open.receiptId ? await fileNames(workspace.id, [open.receiptId]) : new Map<string, string>();
    const [template] = open.recurringId
      ? await db
          .select({ cadence: schema.recurringExpense.cadence, amortize: schema.recurringExpense.amortize })
          .from(schema.recurringExpense)
          .where(and(eq(schema.recurringExpense.id, open.recurringId), eq(schema.recurringExpense.workspaceId, workspace.id)))
          .limit(1)
      : [];
    drawer = {
      id: open.id,
      date: open.date,
      amount: open.amount,
      currency: open.currency,
      vendor: open.vendor,
      category: open.category,
      note: open.note,
      projectId: open.projectId,
      shared: open.shared,
      allocation: open.allocation as AllocationMode | null,
      allocationCustom: open.allocationCustom,
      paidByPartnerId: open.paidByPartnerId,
      receipt: open.receiptId ? { id: open.receiptId, name: names.get(open.receiptId) ?? copy.expenses.receipt } : null,
      repeat: template ?? null,
    };
  }

  return (
    <>
      <PageHeader
        title={copy.shell.expenses}
        actions={
          readOnly ? null : (
            <>
              <ButtonLink href="/expenses/import">{copy.expenses.import}</ButtonLink>
              <ButtonLink href={url({ expense: "new" })} variant="primary" icon="plus">
                {copy.cards.add}
              </ButtonLink>
            </>
          )
        }
      />
      <Tabs active={tab} tabs={TABS.map((t) => ({ key: t.key, label: t.label, href: url({ tab: t.key === "all" ? undefined : t.key }) }))} />
      <FilterRow
        chips={
          <>
            <RangeChip range={range} locale={locale} path="/expenses" params={current} />
            <FilterChip
              label={copy.filters.project}
              value={projects.find((p) => p.id === projectId)?.name ?? copy.filters.all}
              active={projectId ?? "all"}
              options={[{ key: "all", label: copy.filters.all, href: url({ project: undefined }) }, ...projects.map((p) => ({ key: p.id, label: p.name, href: url({ project: p.id }) }))]}
            />
          </>
        }
      />
      <ExpensesTable
        expenses={expenses.map((e) => ({
          id: e.id,
          date: e.date,
          amount: e.amount,
          currency: e.currency,
          category: e.category,
          projectName: e.projectName,
          shared: e.shared,
          partnerName: e.partnerName,
          vendor: e.vendor,
        }))}
        workspace={{ name: workspace.name, baseCurrency: workspace.baseCurrency, locale }}
        projects={projects.filter((p) => !p.archivedAt).map((p) => ({ id: p.id, name: p.name }))}
        columns={EXPENSE_COLUMNS}
        href={{ path: "/expenses", current }}
        readOnly={readOnly}
      />
      {drawerOpen && (sp.expense === "new" ? !readOnly : drawer) ? (
        <ExpenseDrawer
          expense={drawer}
          workspace={{ name: workspace.name, baseCurrency: workspace.baseCurrency, locale, sharedAllocation: workspace.sharedAllocation }}
          projects={projects.map((p) => ({ id: p.id, name: p.name, archived: p.archivedAt !== null }))}
          partners={partners.map((p) => ({ id: p.id, name: p.name }))}
          categories={categories}
          currencies={CURRENCY_CHOICES}
          rules={rules.map((r) => ({ match: r.match, projectId: r.projectId, shared: r.shared, category: r.category }))}
          today={isoDay(dayIn(new Date(), workspace.timezone))}
          closeHref={url({ expense: undefined })}
          readOnly={readOnly}
        />
      ) : null}
    </>
  );
}
