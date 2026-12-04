/**
 * Civil dates in the workspace timezone (DESIGN.md §8 Formats, SPEC.md →
 * Money logic: "All math runs per project per month").
 *
 * A `Day` is a calendar date counted as days since 1970-01-01 in the
 * proleptic Gregorian calendar. It has no timezone: it is the date on the
 * owner's wall calendar. Arithmetic on days is integer arithmetic, so "seven
 * days ago" never drifts by an hour across a DST change. Converting a day to
 * the instant it starts goes through the zone's offset *on that day*.
 */

export type Day = number & { readonly __brand: "Day" };

const MS_PER_DAY = 86_400_000;

/** `day(2025, 9, 30)`; overflowing days and months roll over like Date.UTC (day 0 = last of previous month). */
export function day(y: number, m: number, d: number): Day {
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY) as Day;
}

export function ymd(d: Day): { y: number; m: number; d: number } {
  const date = new Date(d * MS_PER_DAY);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

/** "2025-09-30". */
export function isoDay(d: Day): string {
  const { y, m, d: dd } = ymd(d);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

/** Strict "YYYY-MM-DD" → Day, or null when malformed or not a real date (2025-02-30). */
export function parseIsoDay(text: string | null | undefined): Day | null {
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  return validDay(y, m, d);
}

/** A day from parts typed by a person, or null when it doesn't exist. */
export function validDay(y: number, m: number, d: number): Day | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1970 || y > 9999 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return day(y, m, d);
}

export function addDays(d: Day, n: number): Day {
  return (d + n) as Day;
}

/** Same day-of-month `n` months later, clamped to the month's length (Mar 31 − 1 month = Feb 28). */
export function addMonths(d: Day, n: number): Day {
  const { y, m, d: dd } = ymd(d);
  const index = y * 12 + (m - 1) + n;
  const ty = Math.floor(index / 12);
  const tm = (index % 12) + 1;
  return day(ty, tm, Math.min(dd, daysInMonth(ty, tm)));
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 0 = Sunday … 6 = Saturday. 1970-01-01 was a Thursday. */
export function weekday(d: Day): number {
  return (((d + 4) % 7) + 7) % 7;
}

export function startOfMonth(d: Day): Day {
  const { y, m } = ymd(d);
  return day(y, m, 1);
}

export function endOfMonth(d: Day): Day {
  const { y, m } = ymd(d);
  return day(y, m, daysInMonth(y, m));
}

export function startOfQuarter(d: Day): Day {
  const { y, m } = ymd(d);
  return day(y, m - ((m - 1) % 3), 1);
}

export function startOfYear(d: Day): Day {
  return day(ymd(d).y, 1, 1);
}

/* ------------------------------ timezones ------------------------------ */

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(timeZone, f);
  }
  return f;
}

type WallClock = { y: number; m: number; d: number; hour: number; minute: number; second: number };

function wallClock(at: number, timeZone: string): WallClock {
  const out: Record<string, number> = {};
  for (const p of partsFormatter(timeZone).formatToParts(at)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return { y: out.year ?? 1970, m: out.month ?? 1, d: out.day ?? 1, hour: (out.hour ?? 0) % 24, minute: out.minute ?? 0, second: out.second ?? 0 };
}

/** Milliseconds the zone is ahead of UTC at instant `at` (Paris in summer: +7 200 000). */
export function zoneOffset(at: number, timeZone: string): number {
  const w = wallClock(at, timeZone);
  const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.hour, w.minute, w.second);
  return asUtc - (at - (((at % 1000) + 1000) % 1000));
}

/** The civil date of an instant in a timezone. */
export function dayIn(at: Date | number, timeZone: string): Day {
  const w = wallClock(typeof at === "number" ? at : at.getTime(), timeZone);
  return day(w.y, w.m, w.d);
}

const MS_PER_HOUR = 3_600_000;

/**
 * The instant `d` begins in `timeZone`: local 00:00, or the first instant of
 * the day when the zone skips midnight. Local midnight lies within
 * [wall − 14 h, wall + 12 h]; the offsets just outside that window are the
 * only two that can apply, so the earliest candidate that falls on `d` wins.
 */
export function startOfDay(d: Day, timeZone: string): Date {
  const wall = d * MS_PER_DAY;
  const before = wall - zoneOffset(wall - 15 * MS_PER_HOUR, timeZone);
  const after = wall - zoneOffset(wall + 13 * MS_PER_HOUR, timeZone);
  const valid = [before, after].filter((t) => dayIn(t, timeZone) === d);
  return new Date(valid.length > 0 ? Math.min(...valid) : before);
}

/** Minutes since the local start of the instant's day (0 … 1439; 1499 on a 25-hour day). */
export function minutesIntoDay(at: Date | number, timeZone: string): number {
  const t = typeof at === "number" ? at : at.getTime();
  const start = startOfDay(dayIn(t, timeZone), timeZone).getTime();
  return Math.floor((t - start) / 60_000);
}

/** A Date at UTC noon of the day: safe to format with `timeZone: "UTC"` in any locale. */
export function noonUtc(d: Day): Date {
  return new Date(d * MS_PER_DAY + MS_PER_DAY / 2);
}
