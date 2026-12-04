/** Months as "YYYY-MM". The engine never touches timezones; callers pick the month. */
export type MonthKey = `${number}-${number}` | string;

const RE = /^(\d{4})-(\d{2})$/;

export function parseMonth(key: MonthKey): { year: number; month: number } {
  const m = RE.exec(key);
  if (!m) throw new RangeError(`Not a month: ${key}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) throw new RangeError(`Not a month: ${key}`);
  return { year, month };
}

export function monthKey(year: number, month: number): MonthKey {
  if (month < 1 || month > 12) throw new RangeError(`Not a month: ${month}`);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function addMonths(key: MonthKey, n: number): MonthKey {
  const { year, month } = parseMonth(key);
  const index = year * 12 + (month - 1) + n;
  return monthKey(Math.floor(index / 12), (index % 12) + 1);
}

/** 0 when equal, negative when a < b. */
export function compareMonths(a: MonthKey, b: MonthKey): number {
  const pa = parseMonth(a);
  const pb = parseMonth(b);
  return pa.year * 12 + pa.month - (pb.year * 12 + pb.month);
}

/** Months from `start` to `key`, first month = 1 (SPEC.md → `month`). */
export function monthNumber(start: MonthKey, key: MonthKey): number {
  return compareMonths(key, start) + 1;
}

/** Every month from `from` to `to`, inclusive. */
export function monthRange(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  const n = compareMonths(to, from);
  for (let i = 0; i <= n; i++) out.push(addMonths(from, i));
  return out;
}

/** The month containing an instant, in a timezone ("YYYY-MM"). */
export function monthOf(date: Date, timeZone: string): MonthKey {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", timeZone }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  return monthKey(year, month);
}
