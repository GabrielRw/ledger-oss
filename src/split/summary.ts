import { compareMonths, type MonthKey } from "@/engine";
import { proposed } from "@/lib/copy";
import type { ProjectRun } from "./run";

/**
 * The SPLIT column (DESIGN.md §7): "You 50 · Sam 50" when every partner has a
 * percent of profit; otherwise the names, since a formula has no single number.
 */
export function splitSummary(run: ProjectRun, month: MonthKey): string {
  const current = run.partners.map((p) => {
    const v = run.versions
      .filter((x) => x.partnerId === p.partner.id && compareMonths(x.effectiveFrom, month) <= 0 && (!x.effectiveTo || compareMonths(x.effectiveTo, month) >= 0))
      .sort((a, b) => compareMonths(b.effectiveFrom, a.effectiveFrom))[0];
    return { name: p.partner.name, rule: v?.rule ?? null };
  });
  if (current.length === 0) return `${proposed.you} 100`;
  if (current.every((c) => c.rule === null || (c.rule.type === "percent" && c.rule.basis === "profit"))) {
    const pct = (c: (typeof current)[number]) => (c.rule && c.rule.type === "percent" ? Number(c.rule.percent) : 0);
    const others = current.reduce((s, c) => s + pct(c), 0);
    const fmt = (n: number) => String(Math.round(n * 100) / 100);
    return [`${proposed.you} ${fmt(100 - others)}`, ...current.map((c) => `${c.name} ${fmt(pct(c))}`)].join(" · ");
  }
  return [proposed.you, ...current.map((c) => c.name)].join(" · ");
}
