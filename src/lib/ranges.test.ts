import { describe, expect, it } from "vitest";
import { day, isoDay, type Day } from "./calendar";
import { parseRange, presetRange, previousRange, rangeDays, rangeInstants, rangeLabel, rangeToParams, RANGE_PRESETS, type DateRange } from "./ranges";

const today = day(2025, 10, 6); // the date picker: "Last 7 days" = Sep 30 – Oct 6
const span = (r: Pick<DateRange, "start" | "end"> | null) => (r ? `${isoDay(r.start)}..${isoDay(r.end)}` : null);
const custom = (a: Day, b: Day): DateRange => ({ preset: null, start: a, end: b });

describe("presets", () => {
  it("cover the days the date picker shows, ending today", () => {
    expect(span(presetRange("today", today))).toBe("2025-10-06..2025-10-06");
    expect(span(presetRange("7d", today))).toBe("2025-09-30..2025-10-06");
    expect(span(presetRange("4w", today))).toBe("2025-09-09..2025-10-06");
    expect(span(presetRange("6m", today))).toBe("2025-04-06..2025-10-06");
    expect(span(presetRange("12m", today))).toBe("2024-10-06..2025-10-06");
    expect(span(presetRange("mtd", today))).toBe("2025-10-01..2025-10-06");
    expect(span(presetRange("qtd", today))).toBe("2025-10-01..2025-10-06");
    expect(span(presetRange("qtd", day(2025, 8, 15)))).toBe("2025-07-01..2025-08-15");
    expect(span(presetRange("ytd", today))).toBe("2025-01-01..2025-10-06");
    expect(rangeDays(presetRange("7d", today))).toBe(7);
    expect(rangeDays(presetRange("4w", today))).toBe(28);
  });

  it("starts All time at the first entry, or today without data", () => {
    expect(span(presetRange("all", today, day(2024, 3, 2)))).toBe("2024-03-02..2025-10-06");
    expect(span(presetRange("all", today, null))).toBe("2025-10-06..2025-10-06");
    expect(span(presetRange("all", today, day(2025, 12, 1)))).toBe("2025-10-06..2025-10-06");
  });

  it("are named with the Copy deck's words", () => {
    expect(RANGE_PRESETS.map((p) => rangeLabel(presetRange(p, today), "en-US", today))).toEqual([
      "Today",
      "Last 7 days",
      "Last 4 weeks",
      "Last 6 months",
      "Last 12 months",
      "Month to date",
      "Quarter to date",
      "Year to date",
      "All time",
    ]);
  });
});

describe("custom ranges", () => {
  it("are read from from/to, swapped when reversed and never past today", () => {
    expect(span(parseRange({ from: "2025-09-01", to: "2025-09-15" }, today, "7d"))).toBe("2025-09-01..2025-09-15");
    expect(span(parseRange({ from: "2025-09-15", to: "2025-09-01" }, today, "7d"))).toBe("2025-09-01..2025-09-15");
    expect(span(parseRange({ from: "2025-10-01", to: "2025-12-31" }, today, "7d"))).toBe("2025-10-01..2025-10-06");
    expect(span(parseRange({ from: "2025-11-01", to: "2025-12-31" }, today, "7d"))).toBe("2025-10-06..2025-10-06");
    expect(parseRange({ from: "2025-09-01", to: "2025-09-15", range: "12m" }, today, "7d").preset).toBeNull();
  });

  it("fall back to the page's default when malformed", () => {
    expect(parseRange({ from: "2025-09-31", to: "2025-10-02" }, today, "7d").preset).toBe("7d");
    expect(parseRange({ from: "2025-09-01" }, today, "all").preset).toBe("all");
    expect(parseRange({ range: "13m" }, today, "7d").preset).toBe("7d");
    expect(parseRange({ range: "12m" }, today, "7d").preset).toBe("12m");
    expect(parseRange({}, today, "all", day(2025, 1, 5)).start).toBe(day(2025, 1, 5));
  });

  it("go back to params without the default", () => {
    expect(rangeToParams(presetRange("7d", today), "7d")).toEqual({});
    expect(rangeToParams(presetRange("12m", today), "7d")).toEqual({ range: "12m" });
    expect(rangeToParams(custom(day(2025, 9, 1), day(2025, 9, 15)), "7d")).toEqual({ from: "2025-09-01", to: "2025-09-15" });
  });

  it("are labelled like the deck's dates", () => {
    expect(rangeLabel(custom(day(2025, 9, 30), today), "en-US", today)).toBe("Sep 30 – Oct 6");
    expect(rangeLabel(custom(today, today), "en-US", today)).toBe("Oct 6");
    expect(rangeLabel(custom(day(2024, 9, 30), day(2024, 10, 6)), "en-US", today)).toBe("Sep 30 – Oct 6, 2024"); // ICU shares the year
    expect(rangeLabel(custom(day(2024, 12, 30), day(2025, 1, 6)), "en-US", today)).toBe("Dec 30, 2024 – Jan 6, 2025");
    expect(rangeLabel(custom(day(2025, 9, 30), today), "fr-FR", today)).toMatch(/^30 sept\. – 6 oct\.$/);
  });
});

describe("comparison ranges", () => {
  it("shift by the range's own length", () => {
    expect(span(previousRange(presetRange("7d", today), "period"))).toBe("2025-09-23..2025-09-29");
    expect(span(previousRange(presetRange("today", today), "period"))).toBe("2025-10-05..2025-10-05");
    expect(span(previousRange(presetRange("4w", today), "period"))).toBe("2025-08-12..2025-09-08");
    expect(span(previousRange(custom(day(2025, 9, 1), day(2025, 9, 3)), "period"))).toBe("2025-08-29..2025-08-31");
  });

  it("shift month, quarter and year to date by their unit", () => {
    expect(span(previousRange(presetRange("mtd", day(2025, 10, 10)), "period"))).toBe("2025-09-01..2025-09-10");
    expect(span(previousRange(presetRange("mtd", day(2025, 3, 31)), "period"))).toBe("2025-02-01..2025-02-28");
    expect(span(previousRange(presetRange("qtd", day(2025, 11, 15)), "period"))).toBe("2025-07-01..2025-08-15");
    expect(span(previousRange(presetRange("ytd", today), "period"))).toBe("2024-01-01..2024-10-06");
  });

  it("shift by twelve months for Previous year, and have nothing before All time", () => {
    expect(span(previousRange(presetRange("7d", today), "year"))).toBe("2024-09-30..2024-10-06");
    expect(span(previousRange(custom(day(2024, 2, 29), day(2024, 2, 29)), "year"))).toBe("2023-02-28..2023-02-28");
    expect(previousRange(presetRange("all", today, day(2024, 1, 1)), "period")).toBeNull();
    expect(previousRange(presetRange("all", today, day(2024, 1, 1)), "year")).toBeNull();
  });
});

describe("instants", () => {
  it("cover whole local days, DST included", () => {
    const r = rangeInstants(custom(today, today), "Europe/Paris");
    expect(r.from.toISOString()).toBe("2025-10-05T22:00:00.000Z");
    expect(r.to.toISOString()).toBe("2025-10-06T22:00:00.000Z");
    const week = rangeInstants(custom(day(2025, 10, 20), day(2025, 10, 26)), "Europe/Paris");
    expect(week.from.toISOString()).toBe("2025-10-19T22:00:00.000Z");
    expect(week.to.toISOString()).toBe("2025-10-26T23:00:00.000Z"); // the week has a 25-hour Sunday
  });
});
