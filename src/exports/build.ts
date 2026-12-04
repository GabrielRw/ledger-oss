import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { compareMonths } from "@/engine";
import { addDays, isoDay, startOfDay, type Day } from "@/lib/calendar";
import { minorToDecimal } from "@/lib/format";
import { effectiveAt } from "@/lib/basis";
import { listPayouts } from "@/payouts/store";
import { monthOfDay } from "@/split/months";
import { pnlAmount, pnlLines, type PnlKey } from "@/split/pnl";
import { runProjects } from "@/split/run";
import { toCsv } from "./csv";

/** UF-31: the files an accountant asks for, for a date range; `pnl` is each project's P&L by month (REP-4). */
export const EXPORTS = ["entries", "expenses", "allocations", "payouts", "pnl"] as const;
export type ExportKind = (typeof EXPORTS)[number];

const money = (x: bigint, currency: string) => ({ amount: minorToDecimal(x, currency) });

export async function exportCsv(workspace: Workspace, kind: ExportKind, from: Day, to: Day): Promise<string> {
  const base = workspace.baseCurrency;
  const tz = workspace.timezone;
  if (kind === "entries") {
    const at = effectiveAt(workspace);
    const rows = await db
      .select({ e: schema.entry, project: schema.project.name, provider: schema.connection.provider, counted: sql<string>`to_char((${at} at time zone ${tz}), 'YYYY-MM-DD"T"HH24:MI:SS')` })
      .from(schema.entry)
      .innerJoin(schema.connection, eq(schema.entry.connectionId, schema.connection.id))
      .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
      .where(
        and(
          eq(schema.entry.workspaceId, workspace.id),
          sql`${at} >= ${startOfDay(from, tz).toISOString()}::timestamptz`,
          sql`${at} < ${startOfDay(addDays(to, 1), tz).toISOString()}::timestamptz`,
        ),
      )
      .orderBy(at);
    return toCsv(
      ["date", "type", "status", "project", "source", "store", "description", "customer", "currency", "gross", "fee", "tax", "net", "base_currency", "net_base", "fx_rate", "adjusted_from", "external_id"],
      rows.map(({ e, project, provider, counted }) => [
        counted,
        e.type,
        e.status,
        project,
        provider,
        e.store,
        e.description,
        e.customer,
        e.currency,
        money(e.gross, e.currency),
        money(e.fee, e.currency),
        money(e.tax, e.currency),
        money(e.net, e.currency),
        base,
        money(e.netBase, base),
        e.fxRate,
        e.adjustedFrom,
        e.externalId,
      ]),
    );
  }
  if (kind === "expenses") {
    const rows = await db
      .select({ x: schema.expense, project: schema.project.name, partner: schema.partner.name })
      .from(schema.expense)
      .leftJoin(schema.project, eq(schema.expense.projectId, schema.project.id))
      .leftJoin(schema.partner, eq(schema.expense.paidByPartnerId, schema.partner.id))
      .where(and(eq(schema.expense.workspaceId, workspace.id), gte(schema.expense.date, isoDay(from)), lte(schema.expense.date, isoDay(to))))
      .orderBy(schema.expense.date);
    return toCsv(
      ["date", "vendor", "category", "project", "shared", "allocation", "currency", "amount", "base_currency", "amount_base", "fx_rate", "paid_by", "note"],
      rows.map(({ x, project, partner }) => [
        x.date,
        x.vendor,
        x.category,
        project,
        x.shared ? "yes" : "no",
        x.shared ? (x.allocation ?? workspace.sharedAllocation) : null,
        x.currency,
        money(x.amount, x.currency),
        base,
        money(x.amountBase, base),
        x.fxRate,
        partner ?? workspace.name,
        x.note,
      ]),
    );
  }
  if (kind === "allocations") {
    const projects = await db.select().from(schema.project).where(eq(schema.project.workspaceId, workspace.id)).orderBy(schema.project.name);
    const runs = await runProjects(workspace, projects);
    const first = monthOfDay(from);
    const last = monthOfDay(to);
    const out: (string | { amount: string } | null)[][] = [];
    for (const run of runs.values()) {
      const names = new Map(run.partners.map((p) => [p.partner.id, p.partner.name]));
      for (const row of run.months) {
        if (compareMonths(row.month, first) < 0 || compareMonths(row.month, last) > 0 || !row.result) continue;
        for (const a of row.result.partners) {
          out.push([row.month, row.closed ? "closed" : "open", run.project.name, names.get(a.partnerId) ?? a.partnerId, a.formula, money(a.share, base), money(a.reimbursement, base), money(a.total, base)]);
        }
        out.push([row.month, row.closed ? "closed" : "open", run.project.name, "owner", null, money(row.result.owner, base), money(0n, base), money(row.result.owner, base)]);
      }
    }
    return toCsv(["month", "status", "project", "partner", "rule", "share", "reimbursement", "total"], out);
  }
  if (kind === "pnl") {
    const projects = await db.select().from(schema.project).where(eq(schema.project.workspaceId, workspace.id)).orderBy(schema.project.name);
    const runs = await runProjects(workspace, projects);
    const first = monthOfDay(from);
    const last = monthOfDay(to);
    const out: { month: string; project: string; cells: (string | { amount: string } | null)[] }[] = [];
    for (const run of runs.values()) {
      for (const row of run.months) {
        if (compareMonths(row.month, first) < 0 || compareMonths(row.month, last) > 0) continue;
        const lines = pnlLines(row.figures, row.result, run.settings);
        const off = (k: PnlKey) => money(-pnlAmount(lines, k), base);
        out.push({
          month: row.month,
          project: run.project.name,
          cells: [
            row.month,
            row.closed ? "closed" : "open",
            run.project.name,
            money(pnlAmount(lines, "gross"), base),
            off("refunds"),
            off("fees"),
            off("taxes"),
            money(pnlAmount(lines, "net"), base),
            off("expenses"),
            off("shared"),
            off("contributions"),
            money(pnlAmount(lines, "profit"), base),
            row.result ? off("partners") : null,
            row.result ? money(pnlAmount(lines, "owner"), base) : null,
          ],
        });
      }
    }
    out.sort((a, b) => compareMonths(a.month, b.month) || a.project.localeCompare(b.project));
    return toCsv(
      ["month", "status", "project", "gross", "refunds", "fees", "taxes", "net", "expenses", "shared", "contributions", "profit", "partner_share", "your_take"],
      out.map((r) => r.cells),
    );
  }
  const payouts = (await listPayouts(workspace.id)).filter((p) => p.paidAt >= isoDay(from) && p.paidAt <= isoDay(to)).reverse();
  return toCsv(
    ["paid_at", "partner", "project", "period", "currency", "amount", "method", "note", "proof"],
    payouts.map((p) => [p.paidAt, p.partnerName, p.projectName, p.period, p.currency, money(p.amount, p.currency), p.method, p.note, p.proofName]),
  );
}
