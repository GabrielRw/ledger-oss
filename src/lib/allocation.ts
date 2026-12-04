import { allocateExactly, proRata, Rational } from "@/engine";

/**
 * Shared expenses across projects (SPEC.md → Money logic, UF-25):
 *   Even       — equal parts across the month's active projects
 *   By revenue — in proportion to each project's positive net that month
 *   Custom %   — the percentages set on the expense
 *   Owner pays — no project carries it; it stays out of every split
 * Parts add up to the expense exactly (largest remainder, earlier projects
 * take ties).
 */

export type AllocationMode = "even" | "by_revenue" | "custom" | "owner_pays";

export const ALLOCATION_MODES: readonly AllocationMode[] = ["even", "by_revenue", "custom", "owner_pays"];

/** A project as the month sees it: active means started and not archived by then. */
export type ProjectWeight = { id: string; active: boolean; net: bigint };

export function allocate(amount: bigint, mode: AllocationMode, projects: readonly ProjectWeight[], custom?: Readonly<Record<string, string>> | null): Map<string, bigint> {
  const out = new Map<string, bigint>();
  if (mode === "owner_pays" || amount === 0n) return out;

  if (mode === "custom") {
    const parts = Object.entries(custom ?? {})
      .map(([id, pct]) => ({ id, pct: PERCENT.test(pct) ? Rational.parse(pct) : Rational.ZERO }))
      .filter((p) => p.pct.gt(Rational.ZERO));
    const total = parts.reduce((s, p) => s.add(p.pct), Rational.ZERO);
    if (parts.length === 0 || !total.gt(Rational.ZERO)) return out;
    const exact = parts.map((p) => Rational.of(amount).mul(p.pct).div(total));
    allocateExactly(amount, exact).forEach((v, i) => out.set((parts[i] as { id: string }).id, v));
    return out;
  }

  const active = projects.filter((p) => p.active);
  if (active.length === 0) return out;
  if (mode === "by_revenue") {
    const earning = active.filter((p) => p.net > 0n);
    if (earning.length > 0) {
      proRata(amount, earning.map((p) => p.net)).forEach((v, i) => out.set((earning[i] as ProjectWeight).id, v));
      return out;
    }
    // Nobody earned anything this month: fall back to an even split.
  }
  proRata(amount, active.map(() => 1n)).forEach((v, i) => out.set((active[i] as ProjectWeight).id, v));
  return out;
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

/** Custom percentages as typed: each 0–100 with at most two decimals, adding up to exactly 100. */
export function validCustom(custom: Readonly<Record<string, string>>): boolean {
  const values = Object.values(custom).filter((v) => v.trim() !== "");
  if (values.length === 0 || !values.every((v) => PERCENT.test(v.trim()))) return false;
  const sum = values.reduce((s, v) => s.add(Rational.parse(v.trim())), Rational.ZERO);
  return sum.eq(Rational.of(100)) && values.every((v) => !Rational.parse(v.trim()).gt(Rational.of(100)));
}
