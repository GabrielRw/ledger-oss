import { describe, expect, it } from "vitest";
import { convertMinor, dateKey } from "./convert";

/** Conversion to the base currency at a daily rate (SPEC.md → Money → FX). */

describe("convertMinor", () => {
  it("multiplies by the rate and rounds once to the target's minor unit", () => {
    expect(convertMinor(499n, "EUR", "USD", "1.08")).toBe(539n); // 5.3892
    expect(convertMinor(5000n, "EUR", "USD", "1.08")).toBe(5400n);
    expect(convertMinor(2900n, "USD", "EUR", "0.9259")).toBe(2685n); // 26.8511
  });

  it("never touches floating point: 0.07 × 100 is 7.00, and 1.005 ties away from zero", () => {
    expect(convertMinor(7n, "USD", "USD", "1")).toBe(7n);
    expect(convertMinor(7n, "EUR", "USD", "100")).toBe(700n);
    expect(convertMinor(1005n, "EUR", "USD", "0.1")).toBe(101n); // 1.005 → 1.01
    expect(convertMinor(-1005n, "EUR", "USD", "0.1")).toBe(-101n);
    expect(convertMinor(1004n, "EUR", "USD", "0.1")).toBe(100n);
  });

  it("handles currencies with 0 and 3 minor digits", () => {
    expect(convertMinor(1500n, "JPY", "USD", "0.0067")).toBe(1005n); // ¥1500 → $10.05
    expect(convertMinor(1005n, "USD", "JPY", "149.25")).toBe(1500n); // $10.05 → ¥1499.96 → ¥1500
    expect(convertMinor(1000n, "USD", "KWD", "0.3065")).toBe(3065n); // $10.00 → 3.065 KWD
    expect(convertMinor(3065n, "KWD", "USD", "3.2626")).toBe(1000n);
  });

  it("keeps the amount when both currencies are the same, whatever the rate", () => {
    expect(convertMinor(123n, "USD", "USD", "1.5")).toBe(123n);
  });

  it("works with rates that carry many decimals, as published", () => {
    expect(convertMinor(100n, "EUR", "USD", "1.0812345678901234")).toBe(108n);
    expect(convertMinor(1_000_000_00n, "EUR", "USD", "1.0812345678901234")).toBe(108_123_457n);
  });
});

describe("dateKey", () => {
  it("is the civil date in the workspace timezone, not UTC", () => {
    const at = new Date("2026-03-31T22:30:00Z");
    expect(dateKey(at, "UTC")).toBe("2026-03-31");
    expect(dateKey(at, "Europe/Paris")).toBe("2026-04-01"); // UTC+2 in summer
    expect(dateKey(at, "America/Los_Angeles")).toBe("2026-03-31");
    expect(dateKey(new Date("2026-01-01T05:00:00Z"), "America/Los_Angeles")).toBe("2025-12-31");
  });
});
