import { Rational } from "./rational";

/**
 * Largest-remainder (Hamilton) rounding: exact amounts whose sum is the
 * integer `total` become integers that still sum to `total`. Each amount is
 * floored, then the leftover units go one at a time to the largest
 * fractional parts; ties go to the earlier position.
 */
export function allocateExactly(total: bigint, exact: readonly Rational[]): bigint[] {
  const sum = exact.reduce((a, b) => a.add(b), Rational.ZERO);
  if (!sum.eq(Rational.of(total))) {
    throw new RangeError(`Amounts sum to ${sum.toString()}, not ${total}.`);
  }
  const floors = exact.map((r) => r.floor());
  let leftover = total - floors.reduce((a, b) => a + b, 0n);
  const order = exact
    .map((r, i) => ({ i, frac: r.frac() }))
    .sort((a, b) => b.frac.cmp(a.frac) || a.i - b.i);
  for (const { i } of order) {
    if (leftover <= 0n) break;
    floors[i] = (floors[i] as bigint) + 1n;
    leftover -= 1n;
  }
  return floors;
}

/** Splits `total` by integer weights, exact to the unit. Zero weights get 0. */
export function proRata(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n) return weights.map(() => 0n);
  const exact = weights.map((w) => Rational.of(total * w, sum));
  return allocateExactly(total, exact);
}

/** Base-currency units → minor units (cents), ties away from zero. */
export function unitsToMinor(units: Rational, minorDigits: number): bigint {
  return units.mul(Rational.of(10n ** BigInt(minorDigits))).roundHalfAwayFromZero();
}

/** Minor units → base-currency units, exact. */
export function minorToUnits(minor: bigint, minorDigits: number): Rational {
  return Rational.of(minor, 10n ** BigInt(minorDigits));
}
