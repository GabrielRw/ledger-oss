import type { Payout } from "@/db/schema";
import type { MonthKey } from "@/engine";
import type { ProjectRun } from "@/split/run";
import type { PayoutRow } from "./store";

/**
 * What's due and what's owed (UF-29), pure: closed months' allocations with
 * what was paid against each, and every month so far minus every payout.
 */

export type ItemStatus = "due" | "partial" | "paid";

/** One partner's money for one closed month of one project. */
export type DueItem = {
  partnerId: string;
  partnerName: string;
  projectId: string;
  projectName: string;
  month: MonthKey;
  due: bigint;
  paid: bigint;
  remaining: bigint;
  status: ItemStatus;
};

const key = (partnerId: string, projectId: string | null, month: string | null) => `${partnerId}|${projectId ?? ""}|${month ?? ""}`;

export function statusOf(due: bigint, paid: bigint): ItemStatus {
  if (paid <= 0n) return "due";
  return paid >= due ? "paid" : "partial";
}

/** Closed months' allocations, each with what was paid against it. */
export function dueItems(runs: ReadonlyMap<string, ProjectRun>, payouts: readonly PayoutRow[]): DueItem[] {
  const paid = new Map<string, bigint>();
  for (const p of payouts) paid.set(key(p.partnerId, p.projectId, p.period), (paid.get(key(p.partnerId, p.projectId, p.period)) ?? 0n) + p.amount);
  const out: DueItem[] = [];
  for (const run of runs.values()) {
    const names = new Map(run.partners.map((p) => [p.partner.id, p.partner.name]));
    for (const row of run.months) {
      if (!row.closed || !row.result) continue;
      for (const a of row.result.partners) {
        if (a.total <= 0n) continue;
        const p = paid.get(key(a.partnerId, run.project.id, row.month)) ?? 0n;
        out.push({
          partnerId: a.partnerId,
          partnerName: names.get(a.partnerId) ?? "",
          projectId: run.project.id,
          projectName: run.project.name,
          month: row.month,
          due: a.total,
          paid: p,
          remaining: a.total - p > 0n ? a.total - p : 0n,
          status: statusOf(a.total, p),
        });
      }
    }
  }
  return out.sort((a, b) => b.month.localeCompare(a.month) || a.partnerName.localeCompare(b.partnerName));
}

/** Status of each payout: its month's item once paid against, Paid when it has no closed month. */
export function payoutStatus(items: readonly DueItem[], p: Pick<Payout, "partnerId" | "projectId" | "period">): ItemStatus {
  const item = items.find((i) => i.partnerId === p.partnerId && i.projectId === p.projectId && i.month === p.period);
  return item ? item.status : "paid";
}

/** What each partner is owed on each project: every month's share so far, minus what was paid. */
export function owedBalances(runs: ReadonlyMap<string, ProjectRun>, payouts: readonly PayoutRow[]): Map<string, { partnerId: string; projectId: string; accrued: bigint; paid: bigint; owed: bigint }> {
  const out = new Map<string, { partnerId: string; projectId: string; accrued: bigint; paid: bigint; owed: bigint }>();
  const at = (partnerId: string, projectId: string) => {
    const k = `${partnerId}|${projectId}`;
    let v = out.get(k);
    if (!v) {
      v = { partnerId, projectId, accrued: 0n, paid: 0n, owed: 0n };
      out.set(k, v);
    }
    return v;
  };
  for (const run of runs.values()) {
    for (const p of run.partners) at(p.partner.id, run.project.id);
    for (const row of run.months) for (const a of row.result?.partners ?? []) at(a.partnerId, run.project.id).accrued += a.total;
  }
  for (const p of payouts) if (p.projectId) at(p.partnerId, p.projectId).paid += p.amount;
  for (const v of out.values()) v.owed = v.accrued - v.paid;
  return out;
}
