import { formatMoney, formatMoneyCompact, minorUnitDigits, type Locale } from "./format";

/**
 * Chart geometry for the overview cards and the Today chart (DESIGN.md §6).
 * Tick values are exact (`bigint` minor units); only screen positions are
 * floats. Positions are ratios: x 0 → 1 left to right, y 0 → 1 top to bottom.
 */

const NICE = [10n, 20n, 25n, 50n]; // × 10ⁿ⁻¹: 1, 2, 2.5, 5

/**
 * Four gridlines (0, ⅓, ⅔, max) with zero on one of them: the smallest step
 * of 1, 2, 2.5 or 5 × 10ⁿ minor units that fits the data in three intervals.
 * Home: $1,260.00 → $0 · $500 · $1.0K · $1.5K. No data → one major unit a step.
 */
export function niceTicks(min: bigint, max: bigint, currency: string, intervals = 3): bigint[] {
  const lo = min < 0n ? min : 0n;
  const hi = max > 0n ? max : 0n;
  if (lo === 0n && hi === 0n) {
    const unit = 10n ** BigInt(minorUnitDigits(currency));
    return Array.from({ length: intervals + 1 }, (_, i) => BigInt(i) * unit);
  }
  const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
  for (let scale = 1n; ; scale *= 10n) {
    for (const n of NICE) {
      // n/10 × scale must be a whole number of minor units: 2.5 needs scale ≥ 10.
      if ((n * scale) % 10n !== 0n) continue;
      const step = (n * scale) / 10n;
      const below = ceilDiv(-lo, step);
      const above = ceilDiv(hi, step);
      if (below + above <= BigInt(intervals)) {
        const first = -below * step;
        return Array.from({ length: intervals + 1 }, (_, i) => first + BigInt(i) * step);
      }
    }
  }
}

/** `$1.5K · $1.0K · $500 · $0`; ticks below one major unit apart keep their cents (`$0.50`). */
export function axisLabels(ticks: readonly bigint[], currency: string, locale: Locale): string[] {
  const unit = 10n ** BigInt(minorUnitDigits(currency));
  const fractional = ticks.some((t) => t % unit !== 0n);
  return ticks.map((t) => (fractional ? formatMoney(t, currency, locale) : formatMoneyCompact(t, currency, locale)));
}

/** Where a value sits between the lowest (y = 1) and highest (y = 0) tick. */
export function yRatio(value: bigint, ticks: readonly bigint[]): number {
  const lo = ticks[0] ?? 0n;
  const hi = ticks[ticks.length - 1] ?? 1n;
  if (hi === lo) return 1;
  return 1 - Number(value - lo) / Number(hi - lo);
}

/** Evenly spaced x positions; a single point sits at the left edge. */
export function xRatio(index: number, count: number): number {
  return count <= 1 ? 0 : index / (count - 1);
}

export type Point = { x: number; y: number };

/** An SVG path in a `0 0 100 100` box. Null points break the line (nothing drawn after now). */
export function linePath(points: readonly (Point | null)[]): string {
  let d = "";
  let pen = false;
  for (const p of points) {
    if (!p) {
      pen = false;
      continue;
    }
    const x = round(p.x * 100);
    const y = round(p.y * 100);
    d += `${pen ? "L" : "M"}${x} ${y}`;
    pen = true;
  }
  // A lone point draws as a flat line across the plot, so it is still visible.
  if (points.filter(Boolean).length === 1) {
    const only = points.find(Boolean) as Point;
    return `M0 ${round(only.y * 100)}L100 ${round(only.y * 100)}`;
  }
  return d;
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Today chart: cumulative value at each hour boundary of the day, then at
 * "now". `byMinute` holds amounts keyed by minutes since the day started.
 * Hours after `nowMinute` are not drawn.
 */
export function intradayCumulative(byMinute: ReadonlyMap<number, bigint>, nowMinute: number | null, minutesInDay = 1440): { minute: number; value: bigint }[] {
  const sorted = [...byMinute.entries()].sort((a, b) => a[0] - b[0]);
  const at = (minute: number) => {
    let total = 0n;
    for (const [m, v] of sorted) {
      if (m >= minute) break;
      total += v;
    }
    return total;
  };
  const end = nowMinute === null ? minutesInDay : Math.min(nowMinute, minutesInDay);
  const points: { minute: number; value: bigint }[] = [];
  for (let m = 0; m <= end; m += 60) points.push({ minute: m, value: at(m) });
  const last = points[points.length - 1];
  if (!last || last.minute < end) points.push({ minute: end, value: at(end + 1) });
  else last.value = at(end + 1);
  return points;
}

/** The cumulative value up to and including `minute`. */
export function valueAtMinute(byMinute: ReadonlyMap<number, bigint>, minute: number): bigint {
  let total = 0n;
  for (const [m, v] of byMinute) if (m <= minute) total += v;
  return total;
}
