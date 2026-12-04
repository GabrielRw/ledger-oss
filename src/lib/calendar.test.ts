import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  day,
  dayIn,
  daysInMonth,
  endOfMonth,
  isoDay,
  minutesIntoDay,
  parseIsoDay,
  startOfDay,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  validDay,
  weekday,
  ymd,
  zoneOffset,
} from "./calendar";

const iso = (d: ReturnType<typeof day>) => isoDay(d);

describe("civil days", () => {
  it("round-trips and rolls over like the calendar", () => {
    expect(iso(day(2025, 9, 30))).toBe("2025-09-30");
    expect(ymd(day(2025, 9, 30))).toEqual({ y: 2025, m: 9, d: 30 });
    expect(iso(day(2025, 3, 0))).toBe("2025-02-28");
    expect(iso(day(2024, 3, 0))).toBe("2024-02-29");
    expect(iso(day(2025, 13, 1))).toBe("2026-01-01");
    expect(day(1970, 1, 1)).toBe(0);
  });

  it("parses strict ISO days and rejects dates that don't exist", () => {
    expect(parseIsoDay("2025-09-30")).toBe(day(2025, 9, 30));
    expect(parseIsoDay("2024-02-29")).toBe(day(2024, 2, 29));
    for (const bad of ["2025-02-29", "2025-9-30", "2025-13-01", "2025-00-10", "20250930", "", null, undefined, "2025-09-30T00:00"]) {
      expect(parseIsoDay(bad)).toBeNull();
    }
    expect(validDay(2025, 2, 29)).toBeNull();
    expect(validDay(2025, 12, 31)).toBe(day(2025, 12, 31));
    expect(validDay(1969, 12, 31)).toBeNull();
  });

  it("adds months by clamping to the month's length", () => {
    expect(iso(addMonths(day(2025, 3, 31), -1))).toBe("2025-02-28");
    expect(iso(addMonths(day(2024, 3, 31), -1))).toBe("2024-02-29");
    expect(iso(addMonths(day(2025, 1, 31), 1))).toBe("2025-02-28");
    expect(iso(addMonths(day(2025, 12, 15), 1))).toBe("2026-01-15");
    expect(iso(addMonths(day(2025, 1, 15), -13))).toBe("2023-12-15");
    expect(iso(addMonths(day(2025, 10, 6), -12))).toBe("2024-10-06");
    expect(iso(addDays(day(2025, 9, 30), 6))).toBe("2025-10-06");
  });

  it("knows weekdays, months, quarters and years", () => {
    expect(weekday(day(1970, 1, 1))).toBe(4); // Thursday
    expect(weekday(day(2025, 9, 30))).toBe(2); // Tuesday, as in the date picker
    expect(weekday(day(2025, 10, 5))).toBe(0); // Sunday
    expect(weekday(day(1969, 12, 28))).toBe(0); // negative day numbers too
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(iso(startOfMonth(day(2025, 10, 6)))).toBe("2025-10-01");
    expect(iso(endOfMonth(day(2025, 9, 6)))).toBe("2025-09-30");
    expect(iso(startOfQuarter(day(2025, 8, 15)))).toBe("2025-07-01");
    expect(iso(startOfQuarter(day(2025, 10, 6)))).toBe("2025-10-01");
    expect(iso(startOfQuarter(day(2025, 3, 31)))).toBe("2025-01-01");
    expect(iso(startOfYear(day(2025, 10, 6)))).toBe("2025-01-01");
  });
});

describe("timezones", () => {
  it("finds the civil date of an instant in the workspace timezone", () => {
    const at = new Date("2026-03-31T22:30:00Z");
    expect(iso(dayIn(at, "UTC"))).toBe("2026-03-31");
    expect(iso(dayIn(at, "Europe/Paris"))).toBe("2026-04-01");
    expect(iso(dayIn(at, "America/Los_Angeles"))).toBe("2026-03-31");
    expect(iso(dayIn(new Date("2026-01-01T05:00:00Z"), "America/Los_Angeles"))).toBe("2025-12-31");
  });

  it("gives each day the offset it has, not today's", () => {
    expect(startOfDay(day(2026, 10, 10), "Europe/Paris").toISOString()).toBe("2026-10-09T22:00:00.000Z");
    expect(startOfDay(day(2026, 1, 15), "Europe/Paris").toISOString()).toBe("2026-01-14T23:00:00.000Z");
    expect(startOfDay(day(2026, 1, 15), "America/New_York").toISOString()).toBe("2026-01-15T05:00:00.000Z");
    expect(startOfDay(day(2026, 1, 15), "Asia/Kolkata").toISOString()).toBe("2026-01-14T18:30:00.000Z");
    expect(startOfDay(day(2026, 1, 15), "Pacific/Kiritimati").toISOString()).toBe("2026-01-14T10:00:00.000Z");
    expect(startOfDay(day(2026, 1, 15), "Pacific/Pago_Pago").toISOString()).toBe("2026-01-15T11:00:00.000Z");
  });

  it("has 23- and 25-hour days around DST in Paris", () => {
    const hours = (y: number, m: number, d: number) =>
      (startOfDay(day(y, m, d + 1), "Europe/Paris").getTime() - startOfDay(day(y, m, d), "Europe/Paris").getTime()) / 3_600_000;
    expect(startOfDay(day(2026, 3, 29), "Europe/Paris").toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(startOfDay(day(2026, 3, 30), "Europe/Paris").toISOString()).toBe("2026-03-29T22:00:00.000Z");
    expect(hours(2026, 3, 29)).toBe(23);
    expect(startOfDay(day(2026, 10, 25), "Europe/Paris").toISOString()).toBe("2026-10-24T22:00:00.000Z");
    expect(hours(2026, 10, 25)).toBe(25);
    expect(hours(2026, 10, 26)).toBe(24);
  });

  it("starts a day at its first instant when the zone skips midnight (Santiago, Sep 6 2026)", () => {
    const start = startOfDay(day(2026, 9, 6), "America/Santiago");
    expect(start.toISOString()).toBe("2026-09-06T04:00:00.000Z"); // 01:00 local, after the jump
    expect(iso(dayIn(start, "America/Santiago"))).toBe("2026-09-06");
    expect(iso(dayIn(start.getTime() - 1, "America/Santiago"))).toBe("2026-09-05");
    expect(startOfDay(day(2026, 9, 5), "America/Santiago").toISOString()).toBe("2026-09-05T04:00:00.000Z");
  });

  it("measures offsets and minutes into the local day", () => {
    expect(zoneOffset(Date.parse("2026-07-01T12:00:00Z"), "Europe/Paris")).toBe(2 * 3_600_000);
    expect(zoneOffset(Date.parse("2026-01-01T12:00:00.750Z"), "Europe/Paris")).toBe(3_600_000);
    expect(zoneOffset(Date.parse("2026-01-01T12:00:00Z"), "America/St_Johns")).toBe(-3.5 * 3_600_000);
    expect(minutesIntoDay(new Date("2026-10-10T13:30:00Z"), "Europe/Paris")).toBe(15 * 60 + 30);
    expect(minutesIntoDay(new Date("2026-10-10T00:00:00Z"), "UTC")).toBe(0);
    // 03:30 local on the 25-hour day is 4.5 hours in: the repeated hour counts.
    expect(minutesIntoDay(new Date("2026-10-25T02:30:00Z"), "Europe/Paris")).toBe(4 * 60 + 30);
  });
});
