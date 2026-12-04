import type { MonthFigures, MonthResult, ProjectSettings } from "@/engine";

/**
 * REP-4: a project's month as a P&L, top to bottom (SPEC.md → Money logic):
 * net = gross − refunds − fees − taxes, profit = net − expenses − shared,
 * then what the partners get and what's left for the owner. In micro mode
 * URSSAF is the owner's alone: partners split profit before contributions,
 * and the owner's line is what's left after them. What comes off is a
 * negative amount; a closed month reads what it closed with.
 */

export type PnlKey = "gross" | "refunds" | "fees" | "taxes" | "net" | "expenses" | "shared" | "profit" | "partners" | "contributions" | "owner";
export type PnlLine = { key: PnlKey; amount: bigint };

export function pnlLines(figures: MonthFigures, result: MonthResult | null, settings: Pick<ProjectSettings, "micro">): PnlLine[] {
  const contributions = settings.micro ? (figures.contributions ?? 0n) : 0n;
  const net = figures.gross - figures.refunds - figures.fees - figures.taxes;
  const lines: PnlLine[] = [
    { key: "gross", amount: figures.gross },
    { key: "refunds", amount: -figures.refunds },
    { key: "fees", amount: -figures.fees },
  ];
  if (figures.taxes !== 0n) lines.push({ key: "taxes", amount: -figures.taxes });
  lines.push({ key: "net", amount: result?.net ?? net }, { key: "expenses", amount: -figures.expenses }, { key: "shared", amount: -figures.shared });
  lines.push({ key: "profit", amount: result?.profit ?? net - figures.expenses - figures.shared });
  if (result) {
    lines.push({ key: "partners", amount: -result.partners.reduce((sum, p) => sum + p.total, 0n) });
    if (settings.micro) lines.push({ key: "contributions", amount: -contributions });
    lines.push({ key: "owner", amount: result.owner - contributions });
  }
  return lines;
}

/** One line's amount, or 0 when the month doesn't have it. */
export function pnlAmount(lines: readonly PnlLine[], key: PnlKey): bigint {
  return lines.find((l) => l.key === key)?.amount ?? 0n;
}
