import type { Workspace } from "@/db/schema";
import { addMonths, monthKey, type MonthKey } from "@/engine";
import { day, startOfDay, type Day } from "@/lib/calendar";

/**
 * Months as the ledger closes them (pure). Closed months form a run from the
 * first month, so whatever arrives for one counts in the next open month.
 */

export type Locks = {
  closed: ReadonlySet<MonthKey>;
  /** The first open month on or after `month`. */
  openFrom: (month: MonthKey) => MonthKey;
  isClosed: (month: MonthKey) => boolean;
};

export function locksOf(closed: ReadonlySet<MonthKey>): Locks {
  return {
    closed,
    isClosed: (m) => closed.has(m),
    openFrom: (m) => {
      let next = m;
      while (closed.has(next)) next = addMonths(next, 1);
      return next;
    },
  };
}

/** "2025-09" for a civil day. */
export function monthOfDay(d: Day): MonthKey {
  const date = new Date(d * 86_400_000);
  return monthKey(date.getUTCFullYear(), date.getUTCMonth() + 1);
}

/** The first civil day of a month. */
export function firstDayOf(month: MonthKey): Day {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return day(y, m, 1);
}

/** The instant a month starts in the workspace timezone. */
export function monthStart(month: MonthKey, workspace: Pick<Workspace, "timezone">): Date {
  return startOfDay(firstDayOf(month), workspace.timezone);
}

