import { describe, expect, it } from "vitest";
import { Rational } from "./rational";
import { allocateExactly, minorToUnits, proRata, unitsToMinor } from "./rounding";

const r = (n: number | bigint, d: number | bigint = 1) => Rational.of(n, d);

describe("largest-remainder rounding", () => {
  it("makes thirds add up to the cent", () => {
    // $100.00 split three ways: 33.33 + 33.33 + 33.34
    const third = r(10000, 3);
    expect(allocateExactly(10000n, [third, third, third])).toEqual([3334n, 3333n, 3333n]);
  });

  it("gives leftover cents to the largest fractions, ties to the earlier position", () => {
    expect(allocateExactly(100n, [r(33.5 * 2, 2), r(33.5 * 2, 2), r(33)])).toEqual([34n, 33n, 33n]);
    expect(allocateExactly(10n, [r(33, 10), r(35, 10), r(32, 10)])).toEqual([3n, 4n, 3n]);
  });

  it("handles negatives (a loss shared) and an Over owner remainder", () => {
    // −$100.00 shared 50/50: both −50.00
    expect(allocateExactly(-10000n, [r(-5000), r(-5000)])).toEqual([-5000n, -5000n]);
    // thirds of −$1.00: −0.33, −0.33, −0.34 → floors −34 each, then +1 to the two largest fractions
    expect(allocateExactly(-100n, [r(-100, 3), r(-100, 3), r(-100, 3)])).toEqual([-33n, -33n, -34n]);
    // partner takes 150.005 of a 100.00 target; the owner's remainder is −50.005
    expect(allocateExactly(10000n, [Rational.parse("15000.5"), Rational.parse("-5000.5")])).toEqual([15001n, -5001n]);
  });

  it("refuses amounts that don't sum to the total", () => {
    expect(() => allocateExactly(100n, [r(50), r(49)])).toThrow();
  });

  it("proRata splits a total by weights, exact to the unit", () => {
    expect(proRata(100n, [1n, 1n, 1n])).toEqual([34n, 33n, 33n]);
    expect(proRata(100n, [3n, 1n])).toEqual([75n, 25n]);
    expect(proRata(10n, [0n, 0n])).toEqual([0n, 0n]);
    expect(proRata(7n, [2n, 0n, 1n])).toEqual([5n, 0n, 2n]);
  });

  it("converts between minor units and base units for 2- and 0-digit currencies", () => {
    expect(minorToUnits(126000n, 2).toString()).toBe("1260");
    expect(minorToUnits(1n, 2).toString()).toBe("1/100");
    expect(minorToUnits(1500n, 0).toString()).toBe("1500");
    expect(unitsToMinor(Rational.parse("12.345"), 2)).toBe(1235n);
    expect(unitsToMinor(Rational.parse("-12.345"), 2)).toBe(-1235n);
    expect(unitsToMinor(Rational.parse("12.4"), 0)).toBe(12n);
  });
});
