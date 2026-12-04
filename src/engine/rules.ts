import { compareMonths, type MonthKey } from "./months";

/** Percent rules are formulas under the hood: `basis * pct` (SPEC.md → Split engine). */
export type PercentBasis = "profit" | "net" | "gross";

export type RuleSpec =
  | { type: "percent"; basis: PercentBasis; percent: string } // "50", "33.33" — a decimal string, never a float
  | { type: "formula"; formula: string };

/** One version of a partner's rule. Versions are picked by effective month. */
export type RuleVersion = {
  id: string;
  partnerId: string;
  /** Order in the project's partner list; lower runs first and sees more `remaining`. */
  position: number;
  effectiveFrom: MonthKey;
  /** Inclusive; null or absent = open-ended. */
  effectiveTo?: MonthKey | null;
  rule: RuleSpec;
};

/** "profit" means the distributable amount after reimbursements and carried losses, like the 50/50 preset. */
const BASIS_VARIABLE: Record<PercentBasis, string> = {
  profit: "distributable",
  net: "net",
  gross: "gross",
};

const PERCENT = /^\d+(\.\d+)?$/;

export function ruleFormula(rule: RuleSpec): string {
  if (rule.type === "formula") return rule.formula;
  if (!PERCENT.test(rule.percent)) throw new RangeError(`Not a percentage: ${rule.percent}`);
  return `${BASIS_VARIABLE[rule.basis]} * ${rule.percent}%`;
}

export function isActive(version: RuleVersion, month: MonthKey): boolean {
  if (compareMonths(version.effectiveFrom, month) > 0) return false;
  if (version.effectiveTo && compareMonths(version.effectiveTo, month) < 0) return false;
  return true;
}

/**
 * The rules that apply in `month`: for each partner, the active version with
 * the latest effective-from (ties: the later `effectiveTo`-less one wins),
 * ordered by position. Partners with no active version are left out.
 */
export function rulesForMonth(versions: readonly RuleVersion[], month: MonthKey): RuleVersion[] {
  const byPartner = new Map<string, RuleVersion>();
  for (const v of versions) {
    if (!isActive(v, month)) continue;
    const current = byPartner.get(v.partnerId);
    if (!current || compareMonths(v.effectiveFrom, current.effectiveFrom) > 0) byPartner.set(v.partnerId, v);
  }
  return [...byPartner.values()].sort((a, b) => a.position - b.position || a.partnerId.localeCompare(b.partnerId));
}
