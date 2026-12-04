import { Rational } from "@/engine/rational";
import { minorUnitDigits } from "@/lib/format";

/**
 * Pure currency arithmetic. Minor units in, minor units out; the published
 * rate is parsed as an exact decimal, so `4.99 × 1.08` never becomes
 * `5.389200000000001`. One rounding, at the end, ties away from zero.
 */

/** Minor units of `from` → minor units of `to` at `rate` (1 from = rate to). */
export function convertMinor(amount: bigint, from: string, to: string, rate: string): bigint {
  if (from === to) return amount;
  const fromScale = 10n ** BigInt(minorUnitDigits(from));
  const toScale = 10n ** BigInt(minorUnitDigits(to));
  const units = Rational.of(amount, fromScale);
  const target = units.mul(Rational.parse(rate)).mul(Rational.of(toScale));
  return target.roundHalfAwayFromZero();
}

/** "YYYY-MM-DD" of an instant in a timezone. */
export function dateKey(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
