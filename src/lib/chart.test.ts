import { describe, expect, it } from "vitest";
import { axisLabels, intradayCumulative, linePath, niceTicks, valueAtMinute, xRatio, yRatio } from "./chart";

describe("niceTicks", () => {
  it("gives Home's axis for $1,260.00: $0 · $500 · $1.0K · $1.5K", () => {
    const ticks = niceTicks(0n, 126_000n, "USD");
    expect(ticks).toEqual([0n, 50_000n, 100_000n, 150_000n]);
    expect(axisLabels(ticks, "USD", "en-US")).toEqual(["$0", "$500", "$1.0K", "$1.5K"]);
  });

  it("uses steps of 1, 2, 2.5 and 5 × 10ⁿ, always four gridlines", () => {
    expect(niceTicks(0n, 30_000n, "USD")).toEqual([0n, 10_000n, 20_000n, 30_000n]); // exactly fits
    expect(niceTicks(0n, 30_001n, "USD")).toEqual([0n, 20_000n, 40_000n, 60_000n]);
    expect(niceTicks(0n, 70_000n, "USD")).toEqual([0n, 25_000n, 50_000n, 75_000n]);
    expect(niceTicks(0n, 499n, "USD")).toEqual([0n, 200n, 400n, 600n]);
    expect(niceTicks(0n, 3n, "USD")).toEqual([0n, 1n, 2n, 3n]);
    expect(niceTicks(0n, 1_234_567_89n, "USD")).toEqual([0n, 50_000_000n, 100_000_000n, 150_000_000n]);
  });

  it("puts zero on a gridline when values go negative", () => {
    expect(niceTicks(-1_000n, 2_000n, "USD")).toEqual([-1_000n, 0n, 1_000n, 2_000n]);
    expect(niceTicks(-2_900n, 500n, "USD")).toEqual([-4_000n, -2_000n, 0n, 2_000n]);
    expect(niceTicks(-500n, 0n, "USD")).toEqual([-600n, -400n, -200n, 0n]);
    const allNegative = niceTicks(-5_000n, -100n, "USD");
    expect(allNegative[allNegative.length - 1]).toBe(0n);
    expect(allNegative[0]).toBeLessThanOrEqual(-5_000n);
  });

  it("draws one major unit a step with no data", () => {
    expect(niceTicks(0n, 0n, "USD")).toEqual([0n, 100n, 200n, 300n]);
    expect(niceTicks(0n, 0n, "JPY")).toEqual([0n, 1n, 2n, 3n]);
    expect(axisLabels(niceTicks(0n, 0n, "USD"), "USD", "en-US")).toEqual(["$0", "$1", "$2", "$3"]);
  });

  it("keeps cents when steps are smaller than a unit, and follows the locale", () => {
    expect(axisLabels([0n, 50n, 100n, 150n], "USD", "en-US")).toEqual(["$0.00", "$0.50", "$1.00", "$1.50"]);
    expect(axisLabels([-100_000n, 0n, 100_000n, 200_000n], "USD", "en-US")).toEqual(["−$1.0K", "$0", "$1.0K", "$2.0K"]);
    const fr = axisLabels([0n, 50_000n, 100_000n, 150_000n], "EUR", "fr-FR");
    expect(fr[0]).toMatch(/^0\s€$/);
    expect(fr[3]).toMatch(/^1,5\sk\s€$/); // ICU: "1,5 k €"
  });
});

describe("positions", () => {
  it("maps values onto the ticks, top is 0", () => {
    const ticks = [0n, 50_000n, 100_000n, 150_000n];
    expect(yRatio(0n, ticks)).toBe(1);
    expect(yRatio(150_000n, ticks)).toBe(0);
    expect(yRatio(75_000n, ticks)).toBeCloseTo(0.5);
    expect(xRatio(0, 7)).toBe(0);
    expect(xRatio(6, 7)).toBe(1);
    expect(xRatio(0, 1)).toBe(0);
  });

  it("builds paths in a 100 × 100 box and breaks on missing points", () => {
    expect(linePath([{ x: 0, y: 1 }, { x: 0.5, y: 0.25 }, { x: 1, y: 0 }])).toBe("M0 100L50 25L100 0");
    expect(linePath([{ x: 0, y: 1 }, null, { x: 1, y: 0 }, { x: 1, y: 0.5 }])).toBe("M0 100M100 0L100 50");
    expect(linePath([{ x: 0, y: 0.4 }])).toBe("M0 40L100 40");
    expect(linePath([])).toBe("");
  });
});

describe("intraday", () => {
  const byMinute = new Map<number, bigint>([
    [9 * 60 + 12, 126_000n], // a sale at 9:12 AM
    [14 * 60, -2_000n], // a refund at exactly 2:00 PM
  ]);

  it("climbs at hour boundaries and ends at now, like Home", () => {
    const points = intradayCumulative(byMinute, 15 * 60 + 30);
    expect(points[0]).toEqual({ minute: 0, value: 0n });
    expect(points.find((p) => p.minute === 9 * 60)?.value).toBe(0n);
    expect(points.find((p) => p.minute === 10 * 60)?.value).toBe(126_000n);
    expect(points.find((p) => p.minute === 14 * 60)?.value).toBe(126_000n); // the 2:00 PM refund lands after the boundary
    expect(points.find((p) => p.minute === 15 * 60)?.value).toBe(124_000n);
    expect(points[points.length - 1]).toEqual({ minute: 930, value: 124_000n });
    expect(points.some((p) => p.minute > 930)).toBe(false);
  });

  it("includes what happened in the current minute, and covers whole past days", () => {
    expect(intradayCumulative(byMinute, 14 * 60).at(-1)).toEqual({ minute: 840, value: 124_000n });
    const full = intradayCumulative(byMinute, null);
    expect(full).toHaveLength(25);
    expect(full.at(-1)).toEqual({ minute: 1440, value: 124_000n });
    expect(intradayCumulative(byMinute, null, 1380)).toHaveLength(24); // 23-hour day
  });

  it("reads the value at a minute for comparisons", () => {
    expect(valueAtMinute(byMinute, 9 * 60 + 11)).toBe(0n);
    expect(valueAtMinute(byMinute, 9 * 60 + 12)).toBe(126_000n);
    expect(valueAtMinute(byMinute, 1439)).toBe(124_000n);
  });
});
