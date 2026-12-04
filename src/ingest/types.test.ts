import { describe, expect, it } from "vitest";
import { monthlyRecurring } from "./types";

/** MRR normalisation for the Subscriptions tab. */

describe("monthlyRecurring", () => {
  it("monthly is itself; yearly is ÷ 12, rounded to the unit", () => {
    expect(monthlyRecurring(2900n, "month", 1)).toBe(2900n);
    expect(monthlyRecurring(29000n, "year", 1)).toBe(2417n); // 2416.67
    expect(monthlyRecurring(12000n, "year", 1)).toBe(1000n);
    expect(monthlyRecurring(58000n, "year", 1)).toBe(4833n); // 4833.33
  });

  it("spreads multi-interval plans: quarterly ÷ 3, every two years ÷ 24", () => {
    expect(monthlyRecurring(3000n, "month", 3)).toBe(1000n);
    expect(monthlyRecurring(24000n, "year", 2)).toBe(1000n);
  });

  it("weekly × 52 ÷ 12 and daily × 365 ÷ 12", () => {
    expect(monthlyRecurring(1000n, "week", 1)).toBe(4333n); // 4333.33
    expect(monthlyRecurring(100n, "day", 1)).toBe(3042n); // 3041.67
    expect(monthlyRecurring(1000n, "week", 2)).toBe(2167n); // 2166.67
  });

  it("rounds half up on the unit and treats a zero count as one", () => {
    expect(monthlyRecurring(6n, "year", 1)).toBe(1n); // 0.5
    expect(monthlyRecurring(5n, "year", 1)).toBe(0n); // 0.4167
    expect(monthlyRecurring(2900n, "month", 0)).toBe(2900n);
  });
});
