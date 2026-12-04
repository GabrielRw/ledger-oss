import { Rational } from "@/engine";

/**
 * Micro-entreprise rates and thresholds (SPEC.md → Micro-entreprise mode),
 * pure. Every value is a workspace row with a valid-from day; nothing here is
 * a constant the app computes with. `MICRO_DEFAULTS` only seeds a workspace
 * the day micro mode is turned on, and the owner confirms or edits them.
 */

export type Activity = "services_bnc" | "services_bic" | "sales_bic";
export const ACTIVITIES: readonly Activity[] = ["services_bnc", "services_bic", "sales_bic"];
export type RateKind = "contribution" | "versement_liberatoire" | "cfp" | "acre" | "revenue_cap" | "vat_threshold";
export type RateRow = { kind: RateKind; scope: string; value: string; validFrom: string };

/** Services BNC and BIC share the services caps; sales have their own. */
export function groupOf(a: Activity): "services" | "sales" {
  return a === "sales_bic" ? "sales" : "services";
}

/** 2026 values from SPEC.md, checked on urssaf.fr-derived sources in October 2026. ACRE defaults to half the rate. */
export const MICRO_DEFAULTS: { year: number; rows: Omit<RateRow, "validFrom">[] } = {
  year: 2026,
  rows: [
    { kind: "contribution", scope: "services_bnc", value: "26.1" },
    { kind: "contribution", scope: "services_bic", value: "21.2" },
    { kind: "contribution", scope: "sales_bic", value: "12.3" },
    { kind: "versement_liberatoire", scope: "services_bnc", value: "2.2" },
    { kind: "versement_liberatoire", scope: "services_bic", value: "1.7" },
    { kind: "versement_liberatoire", scope: "sales_bic", value: "1" },
    { kind: "cfp", scope: "services_bnc", value: "0.2" },
    { kind: "cfp", scope: "services_bic", value: "0.3" },
    { kind: "cfp", scope: "sales_bic", value: "0.1" },
    { kind: "acre", scope: "services_bnc", value: "13.05" },
    { kind: "acre", scope: "services_bic", value: "10.6" },
    { kind: "acre", scope: "sales_bic", value: "6.15" },
    { kind: "revenue_cap", scope: "services", value: "83600" },
    { kind: "revenue_cap", scope: "sales", value: "203100" },
    { kind: "vat_threshold", scope: "services", value: "37500" },
    { kind: "vat_threshold", scope: "sales", value: "85000" },
  ],
};

/** The row in force on `isoDay`: the latest valid-from on or before it. */
export function valueOn(rows: readonly RateRow[], kind: RateKind, scope: string, isoDay: string): string | null {
  let best: RateRow | null = null;
  for (const r of rows) {
    if (r.kind !== kind || r.scope !== scope || r.validFrom > isoDay) continue;
    if (!best || r.validFrom > best.validFrom) best = r;
  }
  return best?.value ?? null;
}

export type MicroOptions = { versementLiberatoire: boolean; acreUntil: string | null };

/** Rate + CFP (+ versement libératoire), as a percentage; the ACRE rate replaces the rate until its end. */
export function totalRate(rows: readonly RateRow[], activity: Activity, isoDay: string, o: MicroOptions): Rational {
  const acre = o.acreUntil !== null && isoDay <= o.acreUntil ? valueOn(rows, "acre", activity, isoDay) : null;
  const base = acre ?? valueOn(rows, "contribution", activity, isoDay) ?? "0";
  const cfp = valueOn(rows, "cfp", activity, isoDay) ?? "0";
  const vl = o.versementLiberatoire ? (valueOn(rows, "versement_liberatoire", activity, isoDay) ?? "0") : "0";
  return Rational.parse(base).add(Rational.parse(cfp)).add(Rational.parse(vl));
}

/** Received (minor units) × rate, exact: round the period's total once, with roundCents. */
export function contributionsOf(received: Rational, percent: Rational): Rational {
  return received.mul(percent).div(Rational.of(100));
}

/** Minor units, half away from zero: the one rounding a contribution gets. */
export function roundCents(x: Rational): bigint {
  return x.roundHalfAwayFromZero();
}

/** A threshold in minor units of euros ("83600" → 8_360_000n). */
export function thresholdOn(rows: readonly RateRow[], kind: "revenue_cap" | "vat_threshold", group: "services" | "sales", isoDay: string): bigint | null {
  const v = valueOn(rows, kind, group, isoDay);
  if (v === null || !/^\d+(\.\d{1,2})?$/.test(v)) return null;
  return Rational.parse(v).mul(Rational.of(100)).roundHalfAwayFromZero();
}

export type Level = "ok" | "warn" | "alert";

/** 80% warns, 100% alerts (UF-42). */
export function levelOf(used: bigint, limit: bigint): Level {
  if (limit <= 0n) return "ok";
  if (used * 100n >= limit * 100n) return "alert";
  if (used * 100n >= limit * 80n) return "warn";
  return "ok";
}

/**
 * Year-to-date use of a cap: services against the services cap, everything
 * against the sales cap (the higher one covers mixed activity). The fuller wins.
 */
export function capUse(rows: readonly RateRow[], kind: "revenue_cap" | "vat_threshold", isoDay: string, ytd: { services: bigint; sales: bigint }): { used: bigint; limit: bigint; ratio: Rational } | null {
  const services = thresholdOn(rows, kind, "services", isoDay);
  const sales = thresholdOn(rows, kind, "sales", isoDay);
  const options: { used: bigint; limit: bigint }[] = [];
  if (services !== null && (ytd.services !== 0n || ytd.sales === 0n)) options.push({ used: ytd.services, limit: services });
  if (sales !== null && ytd.sales !== 0n) options.push({ used: ytd.services + ytd.sales, limit: sales });
  if (options.length === 0) return null;
  const best = options.map((o) => ({ ...o, ratio: o.limit > 0n ? Rational.of(o.used).div(Rational.of(o.limit)) : Rational.ZERO })).sort((a, b) => (a.ratio.gt(b.ratio) ? -1 : 1))[0];
  return best ?? null;
}

/** "26.100" → "26.1", "83600.00" → "83600": trailing zeros after the point only. */
export function tidy(decimal: string): string {
  return decimal.includes(".") ? decimal.replace(/0+$/, "").replace(/\.$/, "") : decimal;
}
