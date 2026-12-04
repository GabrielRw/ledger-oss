import { compareMonths, type MonthKey } from "@/engine";
import type { ProjectRun } from "./run";

/**
 * The Split tab's month table (DESIGN.md §7): what the project made and what
 * each person got, per month of the page's range, plus the range's total.
 * Splits are computed per month, so a range is widened to whole months.
 * Micro mode: URSSAF is the owner's alone, so the owner's column is their
 * remainder minus the month's contributions; partners' shares never see them.
 */

export type ByMonthRow = {
  month: MonthKey;
  gross: bigint;
  net: bigint;
  profit: bigint;
  /** Each partner's total (share and reimbursement); null when a formula failed that month. */
  partners: Map<string, bigint> | null;
  /** Micro mode: estimated URSSAF contributions, the owner's alone (0 otherwise). */
  contributions: bigint;
  /** The owner's remainder, after contributions in micro mode. */
  owner: bigint | null;
};

export type ByMonth = { rows: ByMonthRow[]; total: Omit<ByMonthRow, "month"> };

export function splitByMonth(run: ProjectRun, from: MonthKey, to: MonthKey): ByMonth {
  const rows: ByMonthRow[] = [];
  for (const m of run.months) {
    if (compareMonths(m.month, from) < 0 || compareMonths(m.month, to) > 0) continue;
    const f = m.figures;
    const net = m.result?.net ?? f.gross - f.refunds - f.fees - f.taxes;
    const profit = m.result?.profit ?? net - f.expenses - f.shared;
    const contributions = run.settings.micro ? (f.contributions ?? 0n) : 0n;
    const partners = m.result ? new Map(run.partners.map((p) => [p.partner.id, m.result?.partners.find((a) => a.partnerId === p.partner.id)?.total ?? 0n])) : null;
    rows.push({ month: m.month, gross: f.gross, net, profit, partners, contributions, owner: m.result ? m.result.owner - contributions : null });
  }
  rows.sort((a, b) => compareMonths(b.month, a.month));

  // A month that failed leaves the shares unknown, so the total's are unknown too.
  const failed = rows.some((r) => r.partners === null);
  const total: ByMonth["total"] = {
    gross: rows.reduce((s, r) => s + r.gross, 0n),
    net: rows.reduce((s, r) => s + r.net, 0n),
    profit: rows.reduce((s, r) => s + r.profit, 0n),
    contributions: rows.reduce((s, r) => s + r.contributions, 0n),
    partners: failed ? null : new Map(run.partners.map((p) => [p.partner.id, rows.reduce((s, r) => s + (r.partners?.get(p.partner.id) ?? 0n), 0n)])),
    owner: failed ? null : rows.reduce((s, r) => s + (r.owner ?? 0n), 0n),
  };
  return { rows, total };
}
