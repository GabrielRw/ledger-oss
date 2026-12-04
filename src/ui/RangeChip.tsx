import type { Workspace } from "@/db/schema";
import { dayIn, isoDay, type Day } from "@/lib/calendar";
import type { Locale } from "@/lib/format";
import { earliestDay } from "@/lib/overview-data";
import { parseRange, rangeInstants, rangeLabel, type DateRange, type RangeParams, type RangePreset } from "@/lib/ranges";
import { DateRangePicker } from "./DateRangePicker";

/** A page's date range, resolved in the workspace timezone, with the instants to query. */
export type PageRange = {
  range: DateRange;
  today: Day;
  earliest: Day | null;
  fallback: RangePreset;
  /** [from, to) for queries; unset for All time so nothing is cut off. */
  from?: Date;
  to?: Date;
};

export async function resolvePageRange(workspace: Workspace, params: RangeParams, fallback: RangePreset, projectId?: string | null, now = new Date()): Promise<PageRange> {
  const today = dayIn(now, workspace.timezone);
  const earliest = await earliestDay({ workspace, projectId });
  const range = parseRange(params, today, fallback, earliest);
  const bounds = range.preset === "all" ? {} : rangeInstants(range, workspace.timezone);
  return { range, today, earliest, fallback, ...bounds };
}

/** The Date range chip with its date range popover, for any page with a range. */
export function RangeChip({ range, locale, path, params }: { range: PageRange; locale: Locale; path: string; params: Record<string, string | undefined> }) {
  return (
    <DateRangePicker
      label={rangeLabel(range.range, locale, range.today)}
      preset={range.range.preset}
      start={isoDay(range.range.start)}
      end={isoDay(range.range.end)}
      today={isoDay(range.today)}
      earliest={range.earliest !== null ? isoDay(range.earliest) : null}
      fallback={range.fallback}
      locale={locale}
      path={path}
      params={params}
    />
  );
}
