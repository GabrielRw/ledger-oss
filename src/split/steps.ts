import type { MonthRow, ProjectRun } from "./run";

/**
 * The Split tab's month drawer (DESIGN.md §7): one month, top to bottom, from
 * what customers paid to what the owner keeps. Each step after a subtotal is
 * signed, so the lines add up: profit + what partners paid themselves − each
 * partner's total − contributions (micro mode, the owner's alone) = keep.
 */

export type Step =
  | { kind: "gross" | "net" | "profit" | "keep"; amount: bigint }
  | { kind: "refunds" | "fees" | "taxes" | "expenses" | "partnerPaid" | "contributions"; amount: bigint }
  | { kind: "partner"; partnerId: string; amount: bigint };

export function monthSteps(run: ProjectRun, row: MonthRow): Step[] {
  const f = row.figures;
  const net = row.result?.net ?? f.gross - f.refunds - f.fees - f.taxes;
  const steps: Step[] = [{ kind: "gross", amount: f.gross }];
  if (f.refunds !== 0n) steps.push({ kind: "refunds", amount: -f.refunds });
  if (f.fees !== 0n) steps.push({ kind: "fees", amount: -f.fees });
  if (f.taxes !== 0n) steps.push({ kind: "taxes", amount: -f.taxes });
  steps.push({ kind: "net", amount: net });
  const expenses = f.expenses + f.shared;
  if (expenses !== 0n) steps.push({ kind: "expenses", amount: -expenses });
  steps.push({ kind: "profit", amount: row.result?.profit ?? net - expenses });
  // A rule that failed leaves the split unknown: the steps stop at profit.
  if (!row.result) return steps;

  if (row.result.partnerPaid !== 0n) steps.push({ kind: "partnerPaid", amount: row.result.partnerPaid });
  for (const p of run.partners) {
    const total = row.result.partners.find((a) => a.partnerId === p.partner.id)?.total ?? 0n;
    if (total !== 0n) steps.push({ kind: "partner", partnerId: p.partner.id, amount: -total });
  }
  const contributions = run.settings.micro ? (f.contributions ?? 0n) : 0n;
  if (run.settings.micro) steps.push({ kind: "contributions", amount: -contributions });
  steps.push({ kind: "keep", amount: row.result.owner - contributions });
  return steps;
}

/** A subtotal line (bold in the drawer), as opposed to a step that adds or takes off. */
export function isSubtotal(step: Step): boolean {
  return step.kind === "gross" || step.kind === "net" || step.kind === "profit" || step.kind === "keep";
}

/** The micro-mode rate the month's contributions came to, in tenths of a percent (263 = 26.3%); null without receipts. */
export function rateTenths(contributions: bigint, received: bigint): bigint | null {
  if (received <= 0n) return null;
  return (contributions * 1000n + received / 2n) / received;
}
