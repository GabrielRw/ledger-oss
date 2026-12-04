import { addDays, addMonths, startOfMonth, endOfMonth, type Day } from "./calendar";
import { copy, lazy } from "./copy";
import { rangeDays, type DateRange } from "./ranges";

/**
 * Time buckets for overview charts (DESIGN.md §6 Overview card). The chip
 * offers Daily, Weekly and Monthly. A one-day range is drawn by the hour so
 * the line has a shape; the chip still reads Daily, the finest it offers.
 */

export type Granularity = "hour" | "day" | "week" | "month";
export type ChosenGranularity = Exclude<Granularity, "hour">;

export const GRANULARITY_LABELS: Record<ChosenGranularity, string> = lazy(() => ({
  day: copy.filters.daily,
  week: copy.filters.weekly,
  month: copy.filters.monthly,
}));

export function parseGranularity(value: unknown): ChosenGranularity | null {
  return value === "day" || value === "week" || value === "month" ? value : null;
}

/** What the chip shows when the owner hasn't picked: Daily up to a quarter, Weekly up to ~6 months, then Monthly. */
export function autoGranularity(range: Pick<DateRange, "start" | "end">): ChosenGranularity {
  const days = rangeDays(range);
  if (days <= 92) return "day";
  if (days <= 200) return "week";
  return "month";
}

/** The bucket size the chart actually uses. */
export function effectiveGranularity(range: Pick<DateRange, "start" | "end">, chosen: ChosenGranularity | null): Granularity {
  if (rangeDays(range) === 1) return "hour";
  return chosen ?? autoGranularity(range);
}

/** One point on the chart. Days are inclusive; hourly buckets share their day and carry the hour. */
export type Bucket = { start: Day; end: Day; hour?: number };

export function makeBuckets(range: Pick<DateRange, "start" | "end">, granularity: Granularity): Bucket[] {
  const out: Bucket[] = [];
  switch (granularity) {
    case "hour":
      for (let h = 0; h < 24; h++) out.push({ start: range.start, end: range.start, hour: h });
      return out;
    case "day":
      for (let d = range.start; d <= range.end; d = addDays(d, 1)) out.push({ start: d, end: d });
      return out;
    case "week":
      for (let d = range.start; d <= range.end; d = addDays(d, 7)) {
        const end = addDays(d, 6);
        out.push({ start: d, end: end > range.end ? range.end : end });
      }
      return out;
    case "month":
      for (let m = startOfMonth(range.start); m <= range.end; m = addMonths(m, 1)) {
        const start = m < range.start ? range.start : m;
        const last = endOfMonth(m);
        out.push({ start, end: last > range.end ? range.end : last });
      }
      return out;
  }
}

/** Index of the bucket holding `d`, or -1. Buckets are sorted and contiguous. */
export function bucketIndex(buckets: readonly Bucket[], d: Day): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const b = buckets[mid] as Bucket;
    if (d < b.start) hi = mid - 1;
    else if (d > b.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/** Sums daily values into buckets (not for hourly buckets, which come from hourly data). */
export function sumIntoBuckets<T>(buckets: readonly Bucket[], daily: ReadonlyMap<Day, T>, zero: () => T, add: (a: T, b: T) => T): T[] {
  const out = buckets.map(() => zero());
  for (const [d, value] of daily) {
    const i = bucketIndex(buckets, d);
    if (i >= 0) out[i] = add(out[i] as T, value);
  }
  return out;
}
