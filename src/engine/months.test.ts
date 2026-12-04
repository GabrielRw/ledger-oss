import { describe, expect, it } from "vitest";
import { addMonths, compareMonths, monthKey, monthNumber, monthOf, monthRange, parseMonth } from "./months";

describe("months", () => {
  it("parses and formats YYYY-MM", () => {
    expect(parseMonth("2025-10")).toEqual({ year: 2025, month: 10 });
    expect(monthKey(2025, 1)).toBe("2025-01");
    expect(() => parseMonth("2025-13")).toThrow();
    expect(() => parseMonth("2025-1")).toThrow();
  });

  it("adds, compares and counts months", () => {
    expect(addMonths("2025-10", 3)).toBe("2026-01");
    expect(addMonths("2025-01", -1)).toBe("2024-12");
    expect(compareMonths("2025-10", "2025-10")).toBe(0);
    expect(compareMonths("2026-01", "2025-10")).toBe(3);
    expect(monthNumber("2025-03", "2025-03")).toBe(1);
    expect(monthNumber("2025-03", "2026-02")).toBe(12);
    expect(monthNumber("2025-03", "2026-03")).toBe(13);
    expect(monthRange("2025-11", "2026-02")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });

  it("finds the month of an instant in the workspace timezone", () => {
    const newYearInParis = new Date("2025-12-31T23:30:00Z"); // 00:30 Jan 1 in Paris
    expect(monthOf(newYearInParis, "Europe/Paris")).toBe("2026-01");
    expect(monthOf(newYearInParis, "America/New_York")).toBe("2025-12");
  });
});
