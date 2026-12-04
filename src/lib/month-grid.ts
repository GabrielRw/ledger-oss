import { addDays, daysInMonth, isoDay, noonUtc, startOfMonth, validDay, weekday, ymd, type Day } from "./calendar";
import type { Locale } from "./format";
import { copy, lazy } from "./copy";

/**
 * Month grids and date fields for the date range popover (DESIGN.md §6).
 * Week starts follow the locale: Sunday for en-US (date picker), Monday for fr-FR.
 */

export function firstWeekday(locale: Locale): 0 | 1 {
  return locale === "fr-FR" ? 1 : 0;
}

/** Weeks of a month: each row has 7 cells, days outside the month are null. Rows: 4 to 6. */
export function monthGrid(month: Day, locale: Locale): (Day | null)[][] {
  const first = startOfMonth(month);
  const { y, m } = ymd(first);
  const lead = (weekday(first) - firstWeekday(locale) + 7) % 7;
  const cells: (Day | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 0; i < daysInMonth(y, m); i++) cells.push(addDays(first, i));
  while (cells.length % 7 !== 0) cells.push(null);
  const rows: (Day | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

/** "Su Mo Tu We Th Fr Sa" (date picker), from the locale's own weekday names. */
export function weekdayLabels(locale: Locale): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const start = firstWeekday(locale);
  // 1970-01-04 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => {
    const name = f.format(noonUtc((3 + start + i) as Day)).replace(/\.$/, "");
    const two = name.slice(0, 2);
    return two.charAt(0).toUpperCase() + two.slice(1);
  });
}

/** "September 2025". */
export function monthLabel(month: Day, locale: Locale): string {
  const label = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(noonUtc(month));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** "Tuesday, September 30, 2025": the accessible name of a day cell. */
export function dayAccessibleName(d: Day, locale: Locale): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(noonUtc(d));
}

/* ------------------------------ date fields ------------------------------ */

export type Segment = "m" | "d" | "y";

/** Segment order of the field: en-US `MM / DD / YYYY` (date picker), fr-FR `DD / MM / YYYY`. */
export function segmentOrder(locale: Locale): Segment[] {
  return locale === "fr-FR" ? ["d", "m", "y"] : ["m", "d", "y"];
}

export const SEGMENT_PLACEHOLDER: Record<Segment, string> = lazy(() => ({ m: copy.dateParts.m, d: copy.dateParts.d, y: copy.dateParts.y }));
export const SEGMENT_LENGTH: Record<Segment, number> = { m: 2, d: 2, y: 4 };

export type Segments = Record<Segment, string>;

export function segmentsOf(d: Day | null): Segments {
  if (d === null) return { m: "", d: "", y: "" };
  const [y, m, dd] = isoDay(d).split("-") as [string, string, string];
  return { m, d: dd, y };
}

/** The day the three segments spell, or null while incomplete or impossible (02 / 30 / 2025). */
export function daySegments(s: Segments): Day | null {
  if (s.m.length !== 2 || s.d.length !== 2 || s.y.length !== 4) return null;
  return validDay(Number(s.y), Number(s.m), Number(s.d));
}

/** Digits only, at most the segment's length. */
export function cleanSegment(segment: Segment, text: string): string {
  return text.replace(/\D/g, "").slice(0, SEGMENT_LENGTH[segment]);
}
