import { allocate, type AllocationMode, type ProjectWeight } from "@/lib/allocation";
import { parseIsoDay, type Day } from "@/lib/calendar";
import { zero, type Totals } from "@/lib/metrics";

/**
 * Expenses per day, pure (SPEC.md → Money logic: profit = net − expenses − shared).
 *
 * For one project: its own expenses, and its slice of each shared expense,
 * allocated for the expense's month. For all projects: everything spent,
 * project expenses on one side, shared and unassigned on the other.
 * Partner-paid amounts follow the same slices, for Reimburse first.
 */

export type ExpenseDay = { expenses: bigint; shared: bigint; paidByPartner: Map<string, bigint> };

/** The columns allocation needs from an expense. */
export type ExpenseFact = {
  id: string;
  projectId: string | null;
  shared: boolean;
  allocation: AllocationMode | null;
  allocationCustom: Record<string, string> | null;
  amountBase: bigint;
  /** ISO day. */
  date: string;
  paidByPartnerId: string | null;
};

/** Per month ("2025-10"): the projects as that month sees them (active, net), for Even and By revenue. */
export type MonthContext = Map<string, ProjectWeight[]>;

export const monthOf = (isoDay: string) => isoDay.slice(0, 7);

function bump(map: Map<Day, ExpenseDay>, d: Day): ExpenseDay {
  let v = map.get(d);
  if (!v) {
    v = { expenses: 0n, shared: 0n, paidByPartner: new Map() };
    map.set(d, v);
  }
  return v;
}

function addPartner(v: ExpenseDay, partnerId: string | null, amount: bigint) {
  if (!partnerId || amount === 0n) return;
  v.paidByPartner.set(partnerId, (v.paidByPartner.get(partnerId) ?? 0n) + amount);
}

/** Each shared expense's parts by project, for its month. Owner pays: no parts. */
export function allocationsFor(rows: readonly ExpenseFact[], contexts: MonthContext, defaultMode: AllocationMode): Map<string, Map<string, bigint>> {
  const out = new Map<string, Map<string, bigint>>();
  for (const e of rows) {
    if (!e.shared) continue;
    out.set(e.id, allocate(e.amountBase, e.allocation ?? defaultMode, contexts.get(monthOf(e.date)) ?? [], e.allocationCustom));
  }
  return out;
}

export function totalsByDay(rows: readonly ExpenseFact[], contexts: MonthContext, defaultMode: AllocationMode, projectId: string | null): Map<Day, ExpenseDay> {
  const out = new Map<Day, ExpenseDay>();
  if (projectId === null) {
    for (const e of rows) {
      const v = bump(out, parseIsoDay(e.date) as Day);
      if (e.projectId) v.expenses += e.amountBase;
      else v.shared += e.amountBase;
      addPartner(v, e.paidByPartnerId, e.amountBase);
    }
    return out;
  }
  const parts = allocationsFor(rows, contexts, defaultMode);
  for (const e of rows) {
    if (e.projectId === projectId) {
      const v = bump(out, parseIsoDay(e.date) as Day);
      v.expenses += e.amountBase;
      addPartner(v, e.paidByPartnerId, e.amountBase);
    } else if (e.shared) {
      const part = parts.get(e.id)?.get(projectId) ?? 0n;
      if (part === 0n) continue;
      const v = bump(out, parseIsoDay(e.date) as Day);
      v.shared += part;
      addPartner(v, e.paidByPartnerId, part);
    }
  }
  return out;
}

/** Each day's expenses added into that day's totals. */
export function withExpenseDays(daily: ReadonlyMap<Day, Totals>, days: ReadonlyMap<Day, ExpenseDay>): Map<Day, Totals> {
  const out = new Map(daily);
  for (const [d, e] of days) {
    const t = out.get(d) ?? zero();
    out.set(d, { ...t, expenses: t.expenses + e.expenses, shared: t.shared + e.shared });
  }
  return out;
}

/** A one-day minute series with that day's expenses at midnight: an expense has a date, not a time. */
export function withExpenseMinutes(minutes: ReadonlyMap<number, Totals> | null, e: ExpenseDay | undefined): Map<number, Totals> | null {
  if (!minutes) return null;
  const out = new Map(minutes);
  if (!e || (e.expenses === 0n && e.shared === 0n)) return out;
  const t = out.get(0) ?? zero();
  out.set(0, { ...t, expenses: t.expenses + e.expenses, shared: t.shared + e.shared });
  return out;
}
