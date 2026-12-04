import { addDays, day, daysInMonth, weekday, ymd, type Day } from "@/lib/calendar";

/**
 * When stores pay (UF-40). Apple pays each fiscal month about 33 days after
 * it ends. Its fiscal year ends on the last Saturday of September; each
 * quarter is 5, 4 and 4 weeks, and a 53-week year adds its extra week to the
 * first quarter's last month. Google and the other stores pay a calendar
 * month around the 15th of the next one. These are estimates: Mark received
 * records what the bank shows.
 */

export type StoreMonth = { key: string; start: Day; end: Day; expectedOn: Day };

const APPLE = new Set(["APP_STORE", "MAC_APP_STORE"]);
/** Stores that pay later in one payment; Stripe and Web Billing sales are paid as they happen. */
export const PAID_LATER = ["APP_STORE", "MAC_APP_STORE", "PLAY_STORE", "AMAZON", "ROKU", "PADDLE"] as const;

export function isPaidLater(store: string | null): boolean {
  return store !== null && (PAID_LATER as readonly string[]).includes(store);
}

/** The last Saturday of September of `year`: Apple's fiscal year `year` ends that day. */
export function appleFiscalYearEnd(year: number): Day {
  let d = day(year, 9, 30);
  while (weekday(d) !== 6) d = addDays(d, -1);
  return d;
}

/** Apple's twelve fiscal months of fiscal year `year`, keyed by the calendar month they're named after. */
export function appleFiscalMonths(year: number): StoreMonth[] {
  const start = addDays(appleFiscalYearEnd(year - 1), 1);
  const end = appleFiscalYearEnd(year);
  const weeks = (end - start + 1) / 7;
  const pattern = [5, 4, weeks === 53 ? 5 : 4, 5, 4, 4, 5, 4, 4, 5, 4, 4];
  const names = [10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const out: StoreMonth[] = [];
  let at = start;
  pattern.forEach((w, i) => {
    const m = names[i] as number;
    const y = m >= 10 ? year - 1 : year;
    const last = addDays(at, w * 7 - 1);
    out.push({ key: `${y}-${String(m).padStart(2, "0")}`, start: at, end: last, expectedOn: addDays(last, 33) });
    at = addDays(last, 1);
  });
  return out;
}

export function appleFiscalMonthOf(d: Day): StoreMonth {
  const { y } = ymd(d);
  const year = d > appleFiscalYearEnd(y) ? y + 1 : y;
  return appleFiscalMonths(year).find((m) => d >= m.start && d <= m.end) as StoreMonth;
}

/** A calendar month, paid around the 15th of the next one. */
export function calendarStoreMonthOf(d: Day): StoreMonth {
  const { y, m } = ymd(d);
  const start = day(y, m, 1);
  const end = day(y, m, daysInMonth(y, m));
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return { key: `${y}-${String(m).padStart(2, "0")}`, start, end, expectedOn: day(ny, nm, 15) };
}

export function storeMonthOf(store: string, d: Day): StoreMonth {
  return APPLE.has(store) ? appleFiscalMonthOf(d) : calendarStoreMonthOf(d);
}

/** The month after `month` in the same store's calendar. */
export function nextStoreMonth(store: string, month: StoreMonth): StoreMonth {
  return storeMonthOf(store, addDays(month.end, 1));
}
