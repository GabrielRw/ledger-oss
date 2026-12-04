import type { Workspace } from "@/db/schema";
import { addDays, day, daysInMonth, parseIsoDay, ymd, type Day } from "@/lib/calendar";

/**
 * Declaration periods (UF-41): monthly, due at the end of the next month, or
 * quarterly, due Apr 30, Jul 31, Oct 31 and Jan 31.
 */

export type Every = "month" | "quarter";
export type DeclarationPeriod = { key: string; start: Day; end: Day; dueOn: Day };

export function periodOf(d: Day, every: Every): DeclarationPeriod {
  const { y, m } = ymd(d);
  if (every === "month") {
    const ny = m === 12 ? y + 1 : y;
    const nm = m === 12 ? 1 : m + 1;
    return { key: `${y}-${String(m).padStart(2, "0")}`, start: day(y, m, 1), end: day(y, m, daysInMonth(y, m)), dueOn: day(ny, nm, daysInMonth(ny, nm)) };
  }
  const q = Math.floor((m - 1) / 3) + 1;
  const first = (q - 1) * 3 + 1;
  const last = first + 2;
  const due = q === 4 ? day(y + 1, 1, 31) : day(y, last + 1, daysInMonth(y, last + 1));
  return { key: `${y}-Q${q}`, start: day(y, first, 1), end: day(y, last, daysInMonth(y, last)), dueOn: due };
}

/** Periods from the one holding `from` to the one holding `to`, oldest first. */
export function periodsBetween(from: Day, to: Day, every: Every): DeclarationPeriod[] {
  const out: DeclarationPeriod[] = [];
  let p = periodOf(from, every);
  while (p.start <= to) {
    out.push(p);
    p = periodOf(addDays(p.end, 1), every);
  }
  return out;
}

export function parsePeriodKey(key: string): { y: number; month?: number; quarter?: number } | null {
  const m = /^(\d{4})-(?:(0[1-9]|1[0-2])|Q([1-4]))$/.exec(key);
  if (!m) return null;
  return { y: Number(m[1]), ...(m[2] ? { month: Number(m[2]) } : {}), ...(m[3] ? { quarter: Number(m[3]) } : {}) };
}

export function periodFromKey(key: string): DeclarationPeriod | null {
  const p = parsePeriodKey(key);
  if (!p) return null;
  if (p.month) return periodOf(day(p.y, p.month, 1), "month");
  return periodOf(day(p.y, ((p.quarter ?? 1) - 1) * 3 + 1, 1), "quarter");
}

/** Periods to declare: from the first one still due when micro mode was turned on, through the one in progress. */
export function declarationPeriods(workspace: Pick<Workspace, "declareEvery" | "microSince">, today: Day): DeclarationPeriod[] {
  const since = parseIsoDay(workspace.microSince) ?? today;
  // A period that ended before micro mode but was still due then is the first one to help with.
  let first = periodOf(since, workspace.declareEvery);
  for (;;) {
    const before = periodOf(addDays(first.start, -1), workspace.declareEvery);
    if (before.dueOn < since) break;
    first = before;
  }
  return periodsBetween(first.start, today, workspace.declareEvery);
}
