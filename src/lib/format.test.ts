import { describe, expect, it } from "vitest";
import {
  decimalToMinor,
  formatCount,
  formatDate,
  formatDateField,
  formatDateRange,
  formatMoney,
  formatMoneyCompact,
  formatPercent,
  formatTime,
  minorToDecimal,
  minorUnitDigits,
} from "./format";

/** ICU uses narrow/no-break spaces; the deck's examples use plain ones. */
const plain = (s: string) => s.replace(/[  ]/g, " ");

const TZ = "America/New_York";
const now = new Date("2025-10-06T19:28:00Z"); // Oct 6, 2025, 3:28 PM in New York

describe("minor units ↔ decimal strings (no floats)", () => {
  it("knows each currency's minor-unit digits", () => {
    expect(minorUnitDigits("USD")).toBe(2);
    expect(minorUnitDigits("EUR")).toBe(2);
    expect(minorUnitDigits("JPY")).toBe(0);
    expect(minorUnitDigits("KWD")).toBe(3);
  });

  it("converts exactly, both ways, including huge and negative amounts", () => {
    expect(minorToDecimal(126000n, "USD")).toBe("1260.00");
    expect(minorToDecimal(5n, "USD")).toBe("0.05");
    expect(minorToDecimal(-1200n, "USD")).toBe("-12.00");
    expect(minorToDecimal(123456789012345678901n, "USD")).toBe("1234567890123456789.01");
    expect(minorToDecimal(1500n, "JPY")).toBe("1500");
    expect(minorToDecimal(1500n, "KWD")).toBe("1.500");
    expect(decimalToMinor("1260.00", "USD")).toBe(126000n);
    expect(decimalToMinor("1260", "USD")).toBe(126000n);
    expect(decimalToMinor("-12.5", "USD")).toBe(-1250n);
    expect(decimalToMinor("1234567890123456789.01", "USD")).toBe(123456789012345678901n);
    expect(() => decimalToMinor("1.234", "USD")).toThrow();
    expect(() => decimalToMinor("abc", "USD")).toThrow();
  });
});

describe("money (DESIGN.md §8 Formats)", () => {
  it("always shows two decimals: $1,260.00", () => {
    expect(formatMoney(126000n, "USD")).toBe("$1,260.00");
    expect(formatMoney(0n, "USD")).toBe("$0.00");
    expect(formatMoney(5n, "USD")).toBe("$0.05");
  });

  it("negative uses U+2212, never a hyphen: −$12.00", () => {
    expect(formatMoney(-1200n, "USD")).toBe("−$12.00");
    expect(formatMoney(-1200n, "USD")).not.toContain("-");
  });

  it("appends the code for another currency in tables: €40.00 EUR", () => {
    expect(plain(formatMoney(4000n, "EUR", "en-US", { base: "USD" }))).toBe("€40.00 EUR");
    expect(formatMoney(4000n, "EUR", "en-US", { base: "EUR" })).toBe("€40.00");
  });

  it("follows the workspace locale: fr-FR 1 260,00 €", () => {
    expect(plain(formatMoney(126000n, "EUR", "fr-FR"))).toBe("1 260,00 €");
    expect(formatMoney(126000n, "EUR", "en-US")).toBe("€1,260.00");
  });

  it("axis labels: $1.5K · $1.0K · $500 · $0", () => {
    expect(formatMoneyCompact(150000n, "USD")).toBe("$1.5K");
    expect(formatMoneyCompact(100000n, "USD")).toBe("$1.0K");
    expect(formatMoneyCompact(50000n, "USD")).toBe("$500");
    expect(formatMoneyCompact(0n, "USD")).toBe("$0");
    expect(formatMoneyCompact(126000000n, "USD")).toBe("$1.3M");
    expect(formatMoneyCompact(-150000n, "USD")).toBe("−$1.5K");
  });

  it("percent and counts", () => {
    expect(formatPercent(50)).toBe("50%");
    expect(formatPercent(12.5)).toBe("12.5%");
    expect(formatCount(2, "partner", "partners")).toBe("2 partners");
    expect(formatCount(1, "partner", "partners")).toBe("1 partner");
    expect(formatCount(3, "unmapped", "unmapped")).toBe("3 unmapped");
  });
});

describe("dates and times (DESIGN.md §8 Formats)", () => {
  it("Oct 6 this year, Oct 6, 2025 other years, fr-FR 6 oct.", () => {
    expect(formatDate(now, { timeZone: TZ, now })).toBe("Oct 6");
    const lastYear = new Date("2024-10-06T19:28:00Z");
    expect(formatDate(lastYear, { timeZone: TZ, now })).toBe("Oct 6, 2024");
    expect(formatDate(now, { locale: "fr-FR", timeZone: "Europe/Paris", now })).toBe("6 oct.");
  });

  it("uses the workspace timezone, not the server's", () => {
    const lateInParis = new Date("2025-10-06T22:30:00Z"); // Oct 7, 00:30 in Paris
    expect(formatDate(lateInParis, { timeZone: "Europe/Paris", now })).toBe("Oct 7");
    expect(formatDate(lateInParis, { timeZone: TZ, now })).toBe("Oct 6");
  });

  it("ranges: Sep 30 – Oct 6 with an en dash", () => {
    const start = new Date("2025-09-30T12:00:00Z");
    expect(plain(formatDateRange(start, now, { timeZone: TZ, now }))).toBe("Sep 30 – Oct 6");
    const earlier = new Date("2024-09-30T12:00:00Z");
    expect(plain(formatDateRange(earlier, now, { timeZone: TZ, now }))).toBe("Sep 30, 2024 – Oct 6, 2025");
  });

  it("time: 3:28 PM, fr-FR 21:28", () => {
    expect(plain(formatTime(now, { timeZone: TZ }))).toBe("3:28 PM");
    expect(formatTime(now, { locale: "fr-FR", timeZone: "Europe/Paris" })).toBe("21:28");
  });

  it("date field segments: 09 / 30 / 2025 (fr-FR: 30 / 09 / 2025)", () => {
    const d = new Date("2025-09-30T12:00:00Z");
    expect(formatDateField(d, { timeZone: TZ })).toBe("09 / 30 / 2025");
    expect(formatDateField(d, { locale: "fr-FR", timeZone: "Europe/Paris" })).toBe("30 / 09 / 2025");
  });
});
