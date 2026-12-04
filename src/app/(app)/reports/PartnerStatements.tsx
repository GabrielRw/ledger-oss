import type { WorkspaceWithRole } from "@/lib/workspace";
import { compareMonths, monthRange, type MonthKey } from "@/engine";
import type { Access } from "@/lib/access";
import { copy } from "@/lib/copy";
import { formatMoney, type Locale } from "@/lib/format";
import { allProjects } from "@/lib/queries";
import { monthStatuses } from "@/split/close";
import { currentMonth, partnerTotal, runProjects } from "@/split/run";
import { buildStatement } from "@/statements/build";
import { monthShort, monthTitle } from "@/statements/month";
import { StatementView } from "@/statements/StatementView";
import { Badge } from "@/ui/Badge";
import { Amount, Drawer, PageHeader, Table } from "@/ui/Page";

/**
 * A partner's Reports (UF-33): one row per month on their projects, with
 * what the split gave them; a row opens that month's statement.
 */
export async function PartnerStatements({ workspace, access, month }: { workspace: WorkspaceWithRole; access: Access; month: string | undefined }) {
  const locale = workspace.locale as Locale;
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const partnerId = access.partnerId;
  const projects = (await allProjects(workspace.id)).filter((p) => access.projectIds?.includes(p.id));
  const thisMonth = currentMonth(workspace);
  const [runs, statuses] = await Promise.all([runProjects(workspace, projects), monthStatuses(workspace)]);
  const starts = [...runs.values()].map((r) => r.settings.startMonth).filter((m) => compareMonths(m, thisMonth) <= 0);
  const first = starts.sort(compareMonths)[0];
  const months: MonthKey[] = first ? monthRange(first, thisMonth).reverse() : [];
  const totalOf = (m: MonthKey) => [...runs.values()].reduce((s, run) => s + (partnerId ? partnerTotal(run.months.find((r) => r.month === m) ?? null, partnerId) : 0n), 0n);

  const open = month && months.includes(month) && partnerId ? await buildStatement(workspace, partnerId, month) : null;
  return (
    <>
      <PageHeader title={copy.shell.reports} />
      <Table
        selectable={false}
        columns={[
          { key: "period", label: copy.payouts.period },
          { key: "status", label: copy.revenue.status },
          { key: "amount", label: copy.revenue.amount },
        ]}
        rows={months.map((m) => {
          const closed = statuses.get(m)?.status === "closed";
          return {
            key: m,
            href: `/reports?month=${m}`,
            selected: m === month,
            cells: [
              <span key="p" style={{ fontWeight: 600, color: "var(--text-title)" }}>
                {monthShort(m, locale)}
              </span>,
              <Badge key="s" variant={closed ? "success" : "neutral"}>
                {closed ? copy.reports.closed : copy.reports.open}
              </Badge>,
              <Amount key="a" value={money(totalOf(m))} />,
            ],
          };
        })}
      />
      {open && month ? (
        <Drawer title={monthTitle(month, locale)} closeHref="/reports">
          <StatementView data={open} pdfHref={`/api/statements/pdf?partner=${partnerId}&month=${month}`} embedded />
        </Drawer>
      ) : null}
    </>
  );
}
