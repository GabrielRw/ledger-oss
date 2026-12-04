import { describe, expect, it } from "vitest";
import { day, isoDay } from "./calendar";
import { cleanSegment, dayAccessibleName, daySegments, monthGrid, monthLabel, segmentOrder, segmentsOf, weekdayLabels } from "./month-grid";

const dd = (d: number | null) => (d === null ? "." : isoDay(d as never).slice(8));

describe("month grid", () => {
  it("lays September 2025 out like the date picker, weeks from Sunday", () => {
    const rows = monthGrid(day(2025, 9, 1), "en-US");
    expect(rows.map((r) => r.map(dd).join(" "))).toEqual([
      ". 01 02 03 04 05 06",
      "07 08 09 10 11 12 13",
      "14 15 16 17 18 19 20",
      "21 22 23 24 25 26 27",
      "28 29 30 . . . .",
    ]);
    expect(monthGrid(day(2025, 10, 15), "en-US")[0]?.map(dd).join(" ")).toBe(". . . 01 02 03 04");
  });

  it("starts weeks on Monday in French and grows to six rows when needed", () => {
    expect(monthGrid(day(2025, 9, 1), "fr-FR")[0]?.map(dd).join(" ")).toBe("01 02 03 04 05 06 07");
    expect(monthGrid(day(2025, 8, 1), "en-US")).toHaveLength(6); // Aug 2025 starts on a Friday
    expect(monthGrid(day(2026, 2, 1), "en-US")).toHaveLength(4); // Feb 2026: Sunday the 1st, 28 days
  });

  it("names weekdays and months from the locale", () => {
    expect(weekdayLabels("en-US")).toEqual(["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
    expect(weekdayLabels("fr-FR")[0]).toBe("Lu");
    expect(monthLabel(day(2025, 9, 1), "en-US")).toBe("September 2025");
    expect(monthLabel(day(2025, 10, 1), "fr-FR")).toBe("Octobre 2025");
    expect(dayAccessibleName(day(2025, 9, 30), "en-US")).toBe("Tuesday, September 30, 2025");
  });
});

describe("date fields", () => {
  it("show and read MM / DD / YYYY, DD / MM / YYYY in French", () => {
    expect(segmentOrder("en-US")).toEqual(["m", "d", "y"]);
    expect(segmentOrder("fr-FR")).toEqual(["d", "m", "y"]);
    expect(segmentsOf(day(2025, 9, 30))).toEqual({ m: "09", d: "30", y: "2025" });
    expect(segmentsOf(null)).toEqual({ m: "", d: "", y: "" });
    expect(daySegments({ m: "10", d: "06", y: "2025" })).toBe(day(2025, 10, 6));
  });

  it("wait for every digit and refuse dates that don't exist", () => {
    expect(daySegments({ m: "10", d: "6", y: "2025" })).toBeNull();
    expect(daySegments({ m: "02", d: "30", y: "2025" })).toBeNull();
    expect(daySegments({ m: "13", d: "01", y: "2025" })).toBeNull();
    expect(cleanSegment("m", "1a2b3")).toBe("12");
    expect(cleanSegment("y", "20255")).toBe("2025");
  });
});
