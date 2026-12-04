import {
  addDays,
  addMonths,
  isoDay,
  noonUtc,
  parseIsoDay,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  type Day,
} from "./calendar";
import { copy, lazy } from "./copy";
import { formatDate, formatDateRange, type Locale } from "./format";

/**
 * Date ranges for filters (DESIGN.md §6 Date range popover). A range is a
 * pair of inclusive civil days in the workspace timezone, optionally named
 * by a preset. Presets end today; custom ranges never reach into the future.
 */

export const RANGE_PRESETS = ["today", "7d", "4w", "6m", "12m", "mtd", "qtd", "ytd", "all"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const PRESET_LABELS: Record<RangePreset, string> = lazy(() => ({
  today: copy.datePicker.today,
  "7d": copy.datePicker.last7Days,
  "4w": copy.datePicker.last4Weeks,
  "6m": copy.datePicker.last6Months,
  "12m": copy.datePicker.last12Months,
  mtd: copy.datePicker.monthToDate,
  qtd: copy.datePicker.quarterToDate,
  ytd: copy.datePicker.yearToDate,
  all: copy.datePicker.allTime,
}));

export type DateRange = { preset: RangePreset | null; start: Day; end: Day };

export type CompareMode = "period" | "year";

export function isPreset(value: unknown): value is RangePreset {
  return typeof value === "string" && (RANGE_PRESETS as readonly string[]).includes(value);
}

/** The days a preset covers on `today`. "All time" starts at the first entry, or today without data. */
export function presetRange(preset: RangePreset, today: Day, earliest?: Day | null): DateRange {
  const span = (start: Day): DateRange => ({ preset, start, end: today });
  switch (preset) {
    case "today":
      return span(today);
    case "7d":
      return span(addDays(today, -6));
    case "4w":
      return span(addDays(today, -27));
    case "6m":
      return span(addMonths(today, -6));
    case "12m":
      return span(addMonths(today, -12));
    case "mtd":
      return span(startOfMonth(today));
    case "qtd":
      return span(startOfQuarter(today));
    case "ytd":
      return span(startOfYear(today));
    case "all":
      return span(earliest !== undefined && earliest !== null && earliest < today ? earliest : today);
  }
}

export type RangeParams = { range?: string | null; from?: string | null; to?: string | null };

/**
 * Search params → range. `from`/`to` (ISO days) win over `range`; a reversed
 * pair is swapped, a future end is clamped to today, anything malformed falls
 * back to `fallback`.
 */
export function parseRange(params: RangeParams, today: Day, fallback: RangePreset, earliest?: Day | null): DateRange {
  const from = parseIsoDay(params.from);
  const to = parseIsoDay(params.to);
  if (from !== null && to !== null) {
    let start = Math.min(from, to) as Day;
    let end = Math.max(from, to) as Day;
    if (end > today) end = today;
    if (start > end) start = end;
    return { preset: null, start, end };
  }
  return presetRange(isPreset(params.range) ? params.range : fallback, today, earliest);
}

/** Range → search params, leaving out the page's default so URLs stay short. */
export function rangeToParams(range: DateRange, fallback: RangePreset): { range?: string; from?: string; to?: string } {
  if (range.preset) return range.preset === fallback ? {} : { range: range.preset };
  return { from: isoDay(range.start), to: isoDay(range.end) };
}

export function rangeDays(range: Pick<DateRange, "start" | "end">): number {
  return range.end - range.start + 1;
}

/**
 * The range a comparison looks at. Previous year shifts both ends by twelve
 * months. Previous period shifts month, quarter and year to date by their own
 * unit (Oct 1–10 → Sep 1–10) and every other range by its own length
 * (Sep 30–Oct 6 → Sep 23–29). All time has nothing before it.
 */
export function previousRange(range: DateRange, mode: CompareMode): DateRange | null {
  if (range.preset === "all") return null;
  if (mode === "year") return { preset: null, start: addMonths(range.start, -12), end: addMonths(range.end, -12) };
  const shift = range.preset === "mtd" ? 1 : range.preset === "qtd" ? 3 : range.preset === "ytd" ? 12 : 0;
  if (shift > 0) return { preset: null, start: addMonths(range.start, -shift), end: addMonths(range.end, -shift) };
  const length = rangeDays(range);
  return { preset: null, start: addDays(range.start, -length), end: addDays(range.start, -1) };
}

/** The instants a range covers, [from, to), for queries on timestamps. */
export function rangeInstants(range: Pick<DateRange, "start" | "end">, timeZone: string): { from: Date; to: Date } {
  return { from: startOfDay(range.start, timeZone), to: startOfDay(addDays(range.end, 1), timeZone) };
}

/** Chip value: the preset's name, or "Sep 30 – Oct 6" (one day: "Oct 6"); other years carry the year. */
export function rangeLabel(range: DateRange, locale: Locale, today: Day): string {
  if (range.preset) return PRESET_LABELS[range.preset];
  return dayRangeLabel(range.start, range.end, locale, today);
}

export function dayLabel(d: Day, locale: Locale, today: Day): string {
  return formatDate(noonUtc(d), { locale, timeZone: "UTC", now: noonUtc(today) });
}

export function dayRangeLabel(start: Day, end: Day, locale: Locale, today: Day): string {
  if (start === end) return dayLabel(start, locale, today);
  return formatDateRange(noonUtc(start), noonUtc(end), { locale, timeZone: "UTC", now: noonUtc(today) });
}
