import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { compareMonths, ruleFormula, type MonthKey } from "@/engine";
import { listPayouts, type PayoutRow } from "@/payouts/store";
import { owedBalances } from "@/payouts/due";
import { runProjects } from "@/split/run";

/**
 * A partner's statement for a month (UF-30): for each project they're on,
 * that month's figures, the rule that ran and what it gave them; the
 * payouts recorded for the month; and what they're owed today.
 */

export type StatementLine = {
  projectId: string;
  projectName: string;
  closed: boolean;
  gross: bigint;
  net: bigint;
  expenses: bigint;
  /** Micro mode, when the project takes contributions off before the split; else null. */
  contributions: bigint | null;
  profit: bigint;
  rule: string | null;
  share: bigint;
  reimbursement: bigint;
  total: bigint;
};

export type StatementData = {
  workspace: Pick<Workspace, "name" | "baseCurrency" | "locale" | "timezone">;
  /** Micro mode: the partner's share is the amount they invoice (SPEC.md → Partner payouts). */
  micro: boolean;
  partner: { id: string; name: string; email: string | null };
  month: MonthKey;
  lines: StatementLine[];
  total: bigint;
  payouts: PayoutRow[];
  owed: bigint;
};

export async function buildStatement(workspace: Workspace, partnerId: string, month: MonthKey, now = new Date()): Promise<StatementData | null> {
  const [partner] = await db
    .select()
    .from(schema.partner)
    .where(and(eq(schema.partner.id, partnerId), eq(schema.partner.workspaceId, workspace.id)))
    .limit(1);
  if (!partner) return null;
  const projects = await db
    .select({ project: schema.project })
    .from(schema.projectPartner)
    .innerJoin(schema.project, eq(schema.projectPartner.projectId, schema.project.id))
    .where(and(eq(schema.projectPartner.workspaceId, workspace.id), eq(schema.projectPartner.partnerId, partnerId)))
    .orderBy(schema.project.name);
  const runs = await runProjects(workspace, projects.map((p) => p.project), undefined, now);
  const lines: StatementLine[] = [];
  for (const { project } of projects) {
    const run = runs.get(project.id);
    const row = run?.months.find((m) => m.month === month);
    if (!run || !row || compareMonths(month, run.settings.startMonth) < 0) continue;
    const mine = row.result?.partners.find((p) => p.partnerId === partnerId);
    const version = run.versions.filter((v) => v.partnerId === partnerId && compareMonths(v.effectiveFrom, month) <= 0).sort((a, b) => compareMonths(b.effectiveFrom, a.effectiveFrom))[0];
    lines.push({
      projectId: project.id,
      projectName: project.name,
      closed: row.closed,
      gross: row.figures.gross,
      net: row.result?.net ?? row.figures.gross - row.figures.refunds - row.figures.fees - row.figures.taxes,
      expenses: row.figures.expenses + row.figures.shared,
      // URSSAF is the owner's alone: a partner's statement never shows it.
      contributions: null,
      profit: row.result?.profit ?? 0n,
      rule: mine?.formula || (version ? ruleFormula(version.rule) : null),
      share: mine?.share ?? 0n,
      reimbursement: mine?.reimbursement ?? 0n,
      total: mine?.total ?? 0n,
    });
  }
  const payouts = await listPayouts(workspace.id, { partnerId });
  const owed = [...owedBalances(runs, payouts).values()].filter((b) => b.partnerId === partnerId).reduce((s, b) => s + b.owed, 0n);
  return {
    workspace: { name: workspace.name, baseCurrency: workspace.baseCurrency, locale: workspace.locale, timezone: workspace.timezone },
    micro: workspace.regime === "micro_fr",
    partner: { id: partner.id, name: partner.name, email: partner.email },
    month,
    lines,
    total: lines.reduce((s, l) => s + l.total, 0n),
    payouts: payouts.filter((p) => p.period === month),
    owed,
  };
}
