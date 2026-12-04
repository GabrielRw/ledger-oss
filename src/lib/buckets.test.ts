import { describe, expect, it } from "vitest";
import { autoGranularity, bucketIndex, effectiveGranularity, makeBuckets, parseGranularity, sumIntoBuckets } from "./buckets";
import { addDays, day, isoDay, type Day } from "./calendar";

const r = (a: Day, b: Day) => ({ start: a, end: b });
const show = (bs: { start: Day; end: Day }[]) => bs.map((b) => `${isoDay(b.start).slice(5)}..${isoDay(b.end).slice(5)}`);

describe("granularity", () => {
  it("picks Daily up to a quarter, Weekly up to ~6 months, then Monthly", () => {
    const today = day(2025, 10, 6);
    expect(autoGranularity(r(addDays(today, -6), today))).toBe("day");
    expect(autoGranularity(r(addDays(today, -91), today))).toBe("day"); // 92 days
    expect(autoGranularity(r(addDays(today, -92), today))).toBe("week"); // 93 days
    expect(autoGranularity(r(addDays(today, -183), today))).toBe("week");
    expect(autoGranularity(r(addDays(today, -200), today))).toBe("month"); // 201 days
    expect(autoGranularity(r(addDays(today, -365), today))).toBe("month");
  });

  it("draws a single day by the hour whatever the chip says, else follows the chip", () => {
    const d = day(2025, 10, 6);
    expect(effectiveGranularity(r(d, d), "week")).toBe("hour");
    expect(effectiveGranularity(r(d, d), null)).toBe("hour");
    expect(effectiveGranularity(r(addDays(d, -6), d), "month")).toBe("month");
    expect(effectiveGranularity(r(addDays(d, -6), d), null)).toBe("day");
  });

  it("reads only the chip's three values from the URL", () => {
    expect(parseGranularity("week")).toBe("week");
    expect(parseGranularity("hour")).toBeNull();
    expect(parseGranularity(undefined)).toBeNull();
  });
});

describe("buckets", () => {
  it("are days, 24 hours, weeks from the range start, or calendar months clipped to the range", () => {
    const today = day(2025, 10, 6);
    expect(makeBuckets(r(addDays(today, -6), today), "day")).toHaveLength(7);
    const hours = makeBuckets(r(today, today), "hour");
    expect(hours).toHaveLength(24);
    expect(hours.map((h) => h.hour)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(show(makeBuckets(r(addDays(today, -27), today), "week"))).toEqual(["09-09..09-15", "09-16..09-22", "09-23..09-29", "09-30..10-06"]);
    expect(show(makeBuckets(r(addDays(today, -29), today), "week"))).toEqual(["09-07..09-13", "09-14..09-20", "09-21..09-27", "09-28..10-04", "10-05..10-06"]);
    expect(show(makeBuckets(r(day(2025, 4, 6), today), "month"))).toEqual([
      "04-06..04-30",
      "05-01..05-31",
      "06-01..06-30",
      "07-01..07-31",
      "08-01..08-31",
      "09-01..09-30",
      "10-01..10-06",
    ]);
    expect(show(makeBuckets(r(day(2024, 2, 10), day(2024, 3, 5)), "month"))).toEqual(["02-10..02-29", "03-01..03-05"]);
  });

  it("finds the bucket of a day and sums daily values into buckets", () => {
    const buckets = makeBuckets(r(day(2025, 9, 9), day(2025, 10, 6)), "week");
    expect(bucketIndex(buckets, day(2025, 9, 9))).toBe(0);
    expect(bucketIndex(buckets, day(2025, 9, 22))).toBe(1);
    expect(bucketIndex(buckets, day(2025, 10, 6))).toBe(3);
    expect(bucketIndex(buckets, day(2025, 9, 8))).toBe(-1);
    expect(bucketIndex(buckets, day(2025, 10, 7))).toBe(-1);
    const daily = new Map<Day, bigint>([
      [day(2025, 9, 10), 100n],
      [day(2025, 9, 15), 250n],
      [day(2025, 10, 1), -50n],
      [day(2025, 10, 9), 999n], // outside: ignored
    ]);
    expect(sumIntoBuckets(buckets, daily, () => 0n, (a, b) => a + b)).toEqual([350n, 0n, 0n, -50n]);
  });
});
