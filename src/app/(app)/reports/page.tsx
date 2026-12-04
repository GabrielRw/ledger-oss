import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { db, schema } from "@/db";
import { addMonths, compareMonths, monthRange, type MonthKey } from "@/engine";
import { addDays, dayIn, isoDay } from "@/lib/calendar";
import { APP_NAME, copy, lazy, proposed } from "@/lib/copy";
import { currentAccess } from "@/lib/access";
import { EMPTY, formatMoney, type Locale } from "@/lib/format";
import { hasPasskey } from "@/lib/reauth";
import { closeChecks, firstMonth, monthStatuses, workspaceMonths } from "@/split/close";
import { firstDayOf } from "@/split/months";
import { pnlAmount, pnlLines, type PnlKey } from "@/split/pnl";
import { currentMonth, runProjects } from "@/split/run";
import { monthShort, monthTitle } from "@/statements/month";
import { Badge } from "@/ui/Badge";
import { ButtonLink } from "@/ui/Button";
import { FilterChip } from "@/ui/FilterChip";
import { Amount, FilterRow, PageHeader, Table } from "@/ui/Page";
import { ExportDrawer } from "./ExportDrawer";
import { PartnerStatements } from "./PartnerStatements";
import { MonthDrawer, type CheckView, type MonthLine } from "./MonthDrawer";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.shell.reports} · ${APP_NAME}` };
}

type Search = { month?: string; reopen?: string; export?: string; from?: string; to?: string; project?: string };

/** The P&L line names (REP-4), from the deck. */
const PNL_LABELS: Record<PnlKey, string> = lazy(() => ({
  gross: copy.home.grossVolume,
  refunds: copy.cards.refunds,
  fees: copy.cards.fees,
  taxes: proposed.tax,
  net: copy.home.netVolume,
  expenses: copy.shell.expenses,
  shared: copy.expenses.shared,
  contributions: copy.micro.contributions,
  profit: copy.home.profit,
  partners: copy.cards.partnerShare,
  owner: copy.cards.yourTake,
}));

/**
 * Reports (DESIGN.md §7): one row per month with Open or Closed; a row opens
 * Close, Statements, Export. The Project chip turns it into that project's
 * P&L by month (REP-4).
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { workspace, access, session } = await currentAccess();
  const sp = await searchParams;
  if (access.role === "cofounder") return <PartnerStatements workspace={workspace} access={access} month={sp.month} />;
  const locale = workspace.locale as Locale;
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const now = new Date();
  const thisMonth = currentMonth(workspace, now);
  const first = (await firstMonth(workspace)) ?? thisMonth;
  const start = compareMonths(first, thisMonth) <= 0 ? first : thisMonth;
  const [statuses, live] = await Promise.all([monthStatuses(workspace), workspaceMonths(workspace, start, thisMonth)]);
  const months = monthRange(start, thisMonth).reverse();
  const owner = workspace.role === "owner";
  const allProjects = await db.select().from(schema.project).where(eq(schema.project.workspaceId, workspace.id)).orderBy(schema.project.name);
  const chosen = allProjects.find((p) => p.id === sp.project) ?? null;
  // REP-4: one project's months, closed ones as they closed.
  const chosenRun = chosen ? (await runProjects(workspace, [chosen], thisMonth, now)).get(chosen.id) : undefined;
  const pnlOf = (m: MonthKey) => {
    const row = chosenRun?.months.find((r) => r.month === m);
    return row && chosenRun ? pnlLines(row.figures, row.result, chosenRun.settings) : null;
  };
  const query = (over: Record<string, string>) => {
    const q = new URLSearchParams({ ...(chosen ? { project: chosen.id } : {}), ...over }).toString();
    return q ? `/reports?${q}` : "/reports";
  };

  const figures = (m: MonthKey): { net: bigint; profit: bigint } | null => {
    if (chosen) {
      const lines = pnlOf(m);
      return lines ? { net: pnlAmount(lines, "net"), profit: pnlAmount(lines, "profit") } : null;
    }
    const s = statuses.get(m);
    if (s?.status === "closed" && s.totals) return { net: BigInt(s.totals.net ?? "0"), profit: BigInt(s.totals.profit ?? "0") };
    const l = live.get(m);
    return { net: l?.net ?? 0n, profit: l?.profit ?? 0n };
  };

  let drawer = null;
  const open = months.find((m) => m === sp.month);
  if (open) {
    const closed = statuses.get(open)?.status === "closed";
    const projects = allProjects;
    const past = compareMonths(open, thisMonth) < 0;
    const checked = !closed && past ? await closeChecks(workspace, open, now) : null;
    const runs = checked?.runs ?? (await runProjects(workspace, projects, thisMonth, now));
    const lines: MonthLine[] = [];
    const partners = new Map<string, string>();
    for (const run of runs.values()) {
      const row = run.months.find((m) => m.month === open);
      if (!row) continue;
      // An archived project shows only in months it had money in.
      const f = row.figures;
      if (run.project.archivedAt && [f.gross, f.refunds, f.fees, f.taxes, f.expenses, f.shared].every((x) => x === 0n)) continue;
      lines.push({ projectId: run.project.id, name: run.project.name, net: money(row.result?.net ?? 0n), profit: row.result ? money(row.result.profit) : EMPTY, over: row.result?.over ?? false, failing: row.error !== null });
      for (const p of run.partners) partners.set(p.partner.id, p.partner.name);
    }
    const checks: CheckView[] | null = checked ? checked.checks.map((c) => ({ ...c, label: monthShort(c.month, locale) })) : null;
    const span = (() => {
      if (closed) {
        const later = [...statuses.entries()].filter(([m, s]) => s.status === "closed" && compareMonths(m, open) >= 0).map(([m]) => m).sort(compareMonths);
        const last = later[later.length - 1] ?? open;
        return last === open ? monthTitle(open, locale) : `${monthShort(open, locale)} – ${monthShort(last, locale)}`;
      }
      const firstOpen = checked?.months[0] ?? open;
      return firstOpen === open ? monthTitle(open, locale) : `${monthShort(firstOpen, locale)} – ${monthShort(open, locale)}`;
    })();
    drawer = (
      <MonthDrawer
        month={open}
        title={monthTitle(open, locale)}
        status={closed ? "closed" : "open"}
        lines={lines}
        checks={checks}
        span={span}
        partners={[...partners.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))}
        exportHref={`/reports?export=1&from=${isoDay(firstDayOf(open))}&to=${isoDay(addDays(firstDayOf(addMonths(open, 1)), -1))}`}
        pnl={chosen ? { project: chosen.name, lines: (pnlOf(open) ?? []).map((l) => ({ key: PNL_LABELS[l.key], value: money(l.amount) })) } : null}
        confirmReopen={sp.reopen === "1"}
        owner={owner}
        passkey={owner && closed ? await hasPasskey(session.user.id) : false}
        closeHref={query({})}
      />
    );
  } else if (sp.export && workspace.role !== "cofounder") {
    const today = isoDay(dayIn(now, workspace.timezone));
    drawer = <ExportDrawer from={sp.from ?? isoDay(firstDayOf(start))} to={sp.to ?? today} locale={locale} closeHref="/reports" />;
  }

  return (
    <>
      <PageHeader title={copy.shell.reports} actions={workspace.role !== "cofounder" ? <ButtonLink href="/reports?export=1">{copy.reports.export}</ButtonLink> : null} />
      <FilterRow
        chips={
          <FilterChip
            label={copy.filters.project}
            value={chosen?.name ?? copy.filters.all}
            active={chosen?.id ?? "all"}
            options={[{ key: "all", label: copy.filters.all, href: "/reports" }, ...allProjects.map((p) => ({ key: p.id, label: p.name, href: `/reports?project=${p.id}` }))]}
          />
        }
      />
      <Table
        selectable={false}
        columns={[
          { key: "period", label: copy.payouts.period },
          { key: "status", label: copy.revenue.status },
          { key: "net", label: copy.projects.net },
          { key: "profit", label: copy.projects.profit },
        ]}
        rows={months.map((m) => {
          const closed = statuses.get(m)?.status === "closed";
          const f = figures(m);
          return {
            key: m,
            href: query({ month: m }),
            cells: [
              <span key="p" style={{ fontWeight: 600, color: "var(--text-title)" }}>
                {monthShort(m, locale)}
              </span>,
              <Badge key="s" variant={closed ? "success" : "neutral"}>
                {closed ? copy.reports.closed : copy.reports.open}
              </Badge>,
              <Amount key="n" value={f ? money(f.net) : EMPTY} />,
              <Amount key="pr" value={f ? money(f.profit) : EMPTY} />,
            ],
          };
        })}
      />
      {drawer}
    </>
  );
}
