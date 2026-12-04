import { describe, expect, it } from "vitest";
import { computeMonth, resolveRules, type MonthFigures, type ProjectSettings, type RuleVersion } from "@/engine";
import { pnlAmount, pnlLines } from "./pnl";

const project = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  startMonth: "2026-01",
  lossRule: "carry_forward",
  reimburseFirst: false,
  micro: false,
  minorDigits: 2,
  ...over,
});

const figures = (over: Partial<MonthFigures> = {}): MonthFigures => ({
  gross: 100_000n,
  refunds: 5_000n,
  fees: 3_000n,
  taxes: 0n,
  expenses: 12_000n,
  shared: 2_000n,
  mrr: 0n,
  ...over,
});

const sam: RuleVersion = { id: "v1", partnerId: "sam", position: 0, effectiveFrom: "2026-01", effectiveTo: null, rule: { type: "percent", basis: "profit", percent: "50" } };

describe("pnlLines", () => {
  it("runs from gross to the owner's take, deductions negative, adding up", () => {
    const f = figures();
    const result = computeMonth(project(), "2026-09", f, resolveRules([sam], "2026-09"));
    const lines = pnlLines(f, result, project());
    expect(lines.map((l) => l.key)).toEqual(["gross", "refunds", "fees", "net", "expenses", "shared", "profit", "partners", "owner"]);
    expect(pnlAmount(lines, "net")).toBe(92_000n); // 1,000.00 − 50.00 − 30.00
    expect(pnlAmount(lines, "profit")).toBe(78_000n); // − 120.00 − 20.00
    expect(pnlAmount(lines, "partners")).toBe(-39_000n);
    expect(pnlAmount(lines, "owner")).toBe(39_000n);
    const sum = (keys: string[]) => lines.filter((l) => keys.includes(l.key)).reduce((s, l) => s + l.amount, 0n);
    expect(sum(["gross", "refunds", "fees"])).toBe(pnlAmount(lines, "net"));
    expect(sum(["net", "expenses", "shared"])).toBe(pnlAmount(lines, "profit"));
    expect(sum(["profit", "partners"])).toBe(pnlAmount(lines, "owner"));
  });

  it("shows tax only when there is some", () => {
    const f = figures({ taxes: 1_000n });
    expect(pnlAmount(pnlLines(f, computeMonth(project(), "2026-09", f, []), project()), "taxes")).toBe(-1_000n);
    expect(pnlLines(figures(), null, project()).some((l) => l.key === "taxes")).toBe(false);
  });

  it("micro mode: partners split profit before contributions, which come off the owner's take alone", () => {
    const f = figures({ received: 100_000n, contributions: 26_100n });
    const micro = project({ micro: true });
    const lines = pnlLines(f, computeMonth(micro, "2026-09", f, resolveRules([sam], "2026-09")), micro);
    expect(lines.map((l) => l.key)).toEqual(["gross", "refunds", "fees", "net", "expenses", "shared", "profit", "partners", "contributions", "owner"]);
    expect(pnlAmount(lines, "profit")).toBe(78_000n); // contributions don't touch profit
    expect(pnlAmount(lines, "partners")).toBe(-39_000n); // Sam's 50% of it
    expect(pnlAmount(lines, "contributions")).toBe(-26_100n);
    expect(pnlAmount(lines, "owner")).toBe(39_000n - 26_100n);
    expect(pnlAmount(lines, "profit") + pnlAmount(lines, "partners") + pnlAmount(lines, "contributions")).toBe(pnlAmount(lines, "owner"));
    expect(pnlLines(figures(), computeMonth(project(), "2026-09", figures(), []), project()).some((l) => l.key === "contributions")).toBe(false);
  });

  it("stops at profit when a rule failed (no result)", () => {
    const lines = pnlLines(figures(), null, project());
    expect(lines.at(-1)).toEqual({ key: "profit", amount: 78_000n });
  });
});
