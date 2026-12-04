import { describe, expect, it } from "vitest";
import { compile, evaluateAmount } from "./evaluate";
import type { RuleVersion } from "./rules";
import {
  computeMonth,
  INITIAL_STATE,
  previewScope,
  resolveRules,
  RuleError,
  runMonths,
  type MonthFigures,
  type MonthResult,
  type ProjectSettings,
} from "./split";

/** Decimal string or number → cents. */
const c = (x: string | number): bigint => {
  const [whole = "0", frac = ""] = String(x).replace("-", "").split(".");
  const n = BigInt(whole + frac.padEnd(2, "0").slice(0, 2));
  return String(x).startsWith("-") ? -n : n;
};

const project = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  startMonth: "2025-01",
  lossRule: "carry_forward",
  reimburseFirst: false,
  micro: false,
  minorDigits: 2,
  ...over,
});

const fig = (gross: string | number, over: Partial<MonthFigures> = {}): MonthFigures => ({
  gross: c(gross),
  refunds: 0n,
  fees: 0n,
  taxes: 0n,
  expenses: 0n,
  shared: 0n,
  mrr: 0n,
  ...over,
});

let seq = 0;
const percent = (partnerId: string, pct: string, basis: "profit" | "net" | "gross" = "profit", position = 0, effectiveFrom = "2025-01", effectiveTo?: string): RuleVersion => ({
  id: `v${++seq}`,
  partnerId,
  position,
  effectiveFrom,
  effectiveTo: effectiveTo ?? null,
  rule: { type: "percent", basis, percent: pct },
});
const formula = (partnerId: string, text: string, position = 0, effectiveFrom = "2025-01"): RuleVersion => ({
  id: `v${++seq}`,
  partnerId,
  position,
  effectiveFrom,
  effectiveTo: null,
  rule: { type: "formula", formula: text },
});

const month = (p: ProjectSettings, key: string, f: MonthFigures, rules: RuleVersion[], state = INITIAL_STATE) =>
  computeMonth(p, key, f, resolveRules(rules, key), state);

const share = (r: MonthResult, partnerId: string) => r.partners.find((p) => p.partnerId === partnerId)?.share;
const total = (r: MonthResult, partnerId: string) => r.partners.find((p) => p.partnerId === partnerId)?.total;

/** Σ partner totals + owner = profit, every month, whatever the rules. */
/** Everyone's money adds up to the month's profit, plus what partners paid personally when it is paid back. */
function assertBalanced(r: MonthResult) {
  const partners = r.partners.reduce((s, p) => s + p.total, 0n);
  expect(partners + r.owner, `${r.month} balances`).toBe(r.profit + r.partnerPaid);
}

describe("percent rules", () => {
  it("run on profit (= distributable), net or gross and leave the owner the remainder", () => {
    const f = fig(1000, { fees: c(100), expenses: c(200) }); // net 900, profit 700
    const r = month(project(), "2025-01", f, [percent("a", "50", "profit", 0), percent("b", "10", "net", 1), percent("c", "5", "gross", 2)]);
    expect(r.net).toBe(c(900));
    expect(r.profit).toBe(c(700));
    expect(r.distributable).toBe(c(700));
    expect(share(r, "a")).toBe(c(350));
    expect(share(r, "b")).toBe(c(90));
    expect(share(r, "c")).toBe(c(50));
    expect(r.owner).toBe(c(210));
    expect(r.over).toBe(false);
    expect(r.partners.map((p) => p.formula)).toEqual(["distributable * 50%", "net * 10%", "gross * 5%"]);
    assertBalanced(r);
  });

  it("accept fractional percentages as text, never as floats", () => {
    const r = month(project(), "2025-01", fig(1000), [percent("a", "33.333")]);
    expect(share(r, "a")).toBe(c("333.33"));
    expect(r.owner).toBe(c("666.67"));
  });
});

describe("exact-cent rounding", () => {
  it("thirds of $1.00 become 34 + 33 + 33 cents, owner 0", () => {
    const rules = ["a", "b", "c"].map((id, i) => formula(id, "distributable / 3", i));
    const r = month(project(), "2025-01", fig("1.00"), rules);
    expect(r.partners.map((p) => p.share)).toEqual([34n, 33n, 33n]);
    expect(r.owner).toBe(0n);
    assertBalanced(r);
  });

  it("half a cent goes to the partner listed first, then the owner", () => {
    const r = month(project(), "2025-01", fig("0.01"), [percent("a", "50")]);
    expect(share(r, "a")).toBe(1n);
    expect(r.owner).toBe(0n);
    assertBalanced(r);
  });

  it("works for a currency without minor units", () => {
    const r = month(project({ minorDigits: 0 }), "2025-01", { ...fig(0), gross: 1001n }, [percent("a", "50")]);
    expect(share(r, "a")).toBe(501n);
    expect(r.owner).toBe(500n);
    assertBalanced(r);
  });

  it("rounds once at the end, not per step", () => {
    // 1201.66 × 30% = 360.498 → 360.50; 1201.66 × 10% × 3 would be 120.166 × 3 if rounded early
    const r = month(project(), "2025-01", fig("1201.66"), [formula("a", "net * 10% * 3")]);
    expect(share(r, "a")).toBe(c("360.50"));
  });
});

describe("ordered rules and `remaining`", () => {
  it("remaining shrinks as earlier partners take their share", () => {
    const rules = [formula("a", "remaining * 50%", 0), formula("b", "remaining * 50%", 1)];
    const r = month(project(), "2025-01", fig(1000), rules);
    expect(share(r, "a")).toBe(c(500));
    expect(share(r, "b")).toBe(c(250));
    expect(r.owner).toBe(c(250));

    const swapped = [formula("a", "remaining * 50%", 1), formula("b", "remaining * 50%", 0)];
    const s = month(project(), "2025-01", fig(1000), swapped);
    expect(share(s, "b")).toBe(c(500));
    expect(share(s, "a")).toBe(c(250));
  });

  it("remaining never goes below 0, so later rules see 0 instead of failing", () => {
    const rules = [formula("a", "200", 0), formula("b", "remaining * 50%", 1)];
    const r = month(project(), "2025-01", fig(100), rules);
    expect(share(r, "a")).toBe(c(200));
    expect(share(r, "b")).toBe(0n);
    expect(r.over).toBe(true);
  });
});

describe("Over guard", () => {
  it("flags partners taking more than distributable; the owner goes negative", () => {
    const rules = [percent("a", "60", "profit", 0), percent("b", "60", "profit", 1)];
    const r = month(project(), "2025-01", fig(1000), rules);
    expect(r.over).toBe(true);
    expect(share(r, "a")).toBe(c(600));
    expect(share(r, "b")).toBe(c(600));
    expect(r.owner).toBe(c(-200));
    assertBalanced(r);
  });

  it("is not raised at exactly 100%", () => {
    const r = month(project(), "2025-01", fig(1000), [percent("a", "100")]);
    expect(r.over).toBe(false);
    expect(r.owner).toBe(0n);
  });

  it("a retainer in a flat month is Over", () => {
    const r = month(project(), "2025-01", fig(0), [formula("a", "200 + distributable * 10%")]);
    expect(share(r, "a")).toBe(c(200));
    expect(r.owner).toBe(c(-200));
    expect(r.over).toBe(true);
  });
});

describe("loss rules", () => {
  const months = (profits: (string | number)[]) =>
    profits.map((p, i) => ({ month: `2025-0${i + 1}`, figures: fig(0, { gross: c(p) }) }));

  it("Carry forward: a loss offsets later profit before anything is shared", () => {
    const [jan, feb, mar] = runMonths(project(), [percent("a", "50")], months([-100, 300, 50])) as [MonthResult, MonthResult, MonthResult];
    expect(jan.profit).toBe(c(-100));
    expect(jan.distributable).toBe(0n);
    expect(share(jan, "a")).toBe(0n);
    expect(jan.owner).toBe(c(-100));
    expect(jan.state.carriedLoss).toBe(c(100));

    expect(feb.lossOffset).toBe(c(100));
    expect(feb.distributable).toBe(c(200));
    expect(share(feb, "a")).toBe(c(100));
    expect(feb.owner).toBe(c(200));
    expect(feb.state.carriedLoss).toBe(0n);

    expect(share(mar, "a")).toBe(c(25));
    expect(mar.owner).toBe(c(25));
    for (const r of [jan, feb, mar]) assertBalanced(r);
  });

  it("Carry forward: a bigger loss keeps carrying", () => {
    const [jan, feb, mar] = runMonths(project(), [percent("a", "50")], months([-300, 100, 250])) as [MonthResult, MonthResult, MonthResult];
    expect(jan.state.carriedLoss).toBe(c(300));
    expect(feb.lossOffset).toBe(c(100));
    expect(feb.distributable).toBe(0n);
    expect(share(feb, "a")).toBe(0n);
    expect(feb.owner).toBe(c(100));
    expect(feb.state.carriedLoss).toBe(c(200));
    expect(mar.lossOffset).toBe(c(200));
    expect(mar.distributable).toBe(c(50));
    expect(share(mar, "a")).toBe(c(25));
    expect(mar.state.carriedLoss).toBe(0n);
  });

  it("Share losses: percent partners take their share of a loss; nothing carries", () => {
    const [jan, feb] = runMonths(project({ lossRule: "share_losses" }), [percent("a", "50")], months([-100, 300])) as [MonthResult, MonthResult];
    expect(share(jan, "a")).toBe(c(-50));
    expect(jan.owner).toBe(c(-50));
    expect(jan.over).toBe(false);
    expect(jan.state.carriedLoss).toBe(0n);
    expect(share(feb, "a")).toBe(c(150));
    expect(feb.owner).toBe(c(150));
    assertBalanced(jan);
    assertBalanced(feb);
  });

  it("Share losses: formula partners are not charged, and a retainer in a loss month is Over", () => {
    const rules = [percent("a", "50", "profit", 0), formula("b", "200 + distributable * 10%", 1)];
    const r = month(project({ lossRule: "share_losses" }), "2025-01", fig(-100), rules);
    expect(share(r, "a")).toBe(c(-50));
    expect(share(r, "b")).toBe(c(200));
    expect(r.owner).toBe(c(-250));
    expect(r.over).toBe(true);
    assertBalanced(r);
  });

  it("Owner absorbs: a negative month resets to zero for partners", () => {
    const [jan, feb] = runMonths(project({ lossRule: "owner_absorbs" }), [percent("a", "50")], months([-100, 300])) as [MonthResult, MonthResult];
    expect(share(jan, "a")).toBe(0n);
    expect(jan.owner).toBe(c(-100));
    expect(jan.state.carriedLoss).toBe(0n);
    expect(share(feb, "a")).toBe(c(150));
    expect(feb.owner).toBe(c(150));
  });
});

describe("Reimburse first", () => {
  const on = project({ reimburseFirst: true });
  // What a partner paid personally is one of the month's expenses (`expenses` or `shared`), listed again in paidByPartner.

  it("pays partners back before the split, and splits the true profit", () => {
    const r = month(on, "2025-01", fig(1000, { expenses: c(200), paidByPartner: { a: c(200) } }), [percent("a", "50")]);
    expect(r.profit).toBe(c(800));
    expect(r.partnerPaid).toBe(c(200));
    expect(r.reimbursed).toBe(c(200));
    expect(r.distributable).toBe(c(800)); // the expense counts once: in profit, not again in the payback
    expect(share(r, "a")).toBe(c(400));
    expect(total(r, "a")).toBe(c(600));
    expect(r.owner).toBe(c(400));
    expect(r.state.owedReimbursements).toEqual({});
    assertBalanced(r);
  });

  it("pays what came in and carries the rest, with nothing split until it's paid", () => {
    const jan = month(on, "2025-01", fig(100, { expenses: c(300), paidByPartner: { a: c(300) } }), [percent("a", "50")]);
    expect(jan.profit).toBe(c(-200));
    expect(jan.reimbursed).toBe(c(100));
    expect(jan.distributable).toBe(0n);
    expect(share(jan, "a")).toBe(0n);
    expect(jan.owner).toBe(0n);
    expect(jan.state.owedReimbursements).toEqual({ a: c(200) });
    expect(jan.state.carriedLoss).toBe(0n); // the loss is the debt to the partner, not counted twice

    const feb = month(on, "2025-02", fig(500), [percent("a", "50")], jan.state);
    expect(feb.reimbursed).toBe(c(200));
    expect(feb.distributable).toBe(c(300)); // two months: 600 in, 300 spent
    expect(share(feb, "a")).toBe(c(150));
    expect(total(feb, "a")).toBe(c(350));
    expect(feb.owner).toBe(c(150));
    expect(feb.state.owedReimbursements).toEqual({});
    assertBalanced(jan);
    assertBalanced(feb);
  });

  it("splits a short month pro rata between partners owed", () => {
    const r = month(on, "2025-01", fig(100, { expenses: c(400), paidByPartner: { a: c(300), b: c(100) } }), [percent("a", "50", "profit", 0), percent("b", "10", "profit", 1)]);
    expect(total(r, "a")).toBe(c(75));
    expect(total(r, "b")).toBe(c(25));
    expect(r.state.owedReimbursements).toEqual({ a: c(225), b: c(75) });
    assertBalanced(r);
  });

  it("pays nothing back when nothing came in, and carries the loss beyond what partners paid", () => {
    const r = month(on, "2025-01", fig(-50, { expenses: c(100), paidByPartner: { a: c(100) } }), [percent("a", "50")]);
    expect(r.profit).toBe(c(-150));
    expect(r.reimbursed).toBe(0n);
    expect(r.owner).toBe(c(-50));
    expect(r.state.owedReimbursements).toEqual({ a: c(100) });
    expect(r.state.carriedLoss).toBe(c(50));
    assertBalanced(r);
  });

  it("lists a reimbursed partner even without a rule that month", () => {
    const r = month(on, "2025-01", fig(1000, { expenses: c(40), paidByPartner: { b: c(40) } }), [percent("a", "50")]);
    expect(total(r, "b")).toBe(c(40));
    expect(share(r, "a")).toBe(c(480));
    assertBalanced(r);
  });

  it("does nothing when off: a partner's expense is an expense like any other", () => {
    const r = month(project(), "2025-01", fig(1000, { expenses: c(200), paidByPartner: { a: c(200) } }), [percent("a", "50")]);
    expect(r.reimbursed).toBe(0n);
    expect(r.partnerPaid).toBe(0n);
    expect(share(r, "a")).toBe(c(400));
    expect(r.state.owedReimbursements).toEqual({});
    assertBalanced(r);
  });
});

describe("rule versions", () => {
  it("picks the version in force each month; past months keep the old rule", () => {
    const v1 = percent("a", "50", "profit", 0, "2025-01");
    const v2 = percent("a", "30", "profit", 0, "2025-04");
    const months = ["2025-01", "2025-02", "2025-03", "2025-04", "2025-05"].map((m) => ({ month: m, figures: fig(1000) }));
    const results = runMonths(project(), [v1, v2], months);
    expect(results.map((r) => share(r, "a"))).toEqual([c(500), c(500), c(500), c(300), c(300)]);
    expect(results.map((r) => r.partners[0]?.ruleVersionId)).toEqual([v1.id, v1.id, v1.id, v2.id, v2.id]);
  });

  it("leaves out partners before their first version and after an end date", () => {
    const a = percent("a", "50", "profit", 0, "2025-03");
    const b = percent("b", "10", "profit", 1, "2025-01", "2025-02");
    const months = ["2025-01", "2025-02", "2025-03"].map((m) => ({ month: m, figures: fig(1000) }));
    const [jan, feb, mar] = runMonths(project(), [a, b], months) as [MonthResult, MonthResult, MonthResult];
    expect(jan.partners.map((p) => p.partnerId)).toEqual(["b"]);
    expect(feb.partners.map((p) => p.partnerId)).toEqual(["b"]);
    expect(mar.partners.map((p) => p.partnerId)).toEqual(["a"]);
  });

  it("a stored snapshot reproduces a closed month after the rule changed", () => {
    const closed = month(project(), "2025-01", fig(1000), [percent("a", "50")]);
    const snapshot = closed.partners.map((p, i) => ({ partnerId: p.partnerId, ruleVersionId: p.ruleVersionId, position: i, rule: { type: "formula" as const, formula: p.formula } }));
    const again = computeMonth(project(), "2025-01", fig(1000), snapshot);
    expect(again.partners.map((p) => p.share)).toEqual(closed.partners.map((p) => p.share));
    expect(again.owner).toBe(closed.owner);
  });
});

describe("month, ytd_profit and lifetime_profit", () => {
  it("count from the project start and reset the year", () => {
    const p = project({ startMonth: "2025-11" });
    const rules = [formula("m", "month", 0), formula("y", "ytd_profit * 1%", 1), formula("l", "lifetime_profit * 1%", 2)];
    const months = [
      { month: "2025-11", figures: fig(100) },
      { month: "2025-12", figures: fig(200) },
      { month: "2026-01", figures: fig(300) },
    ];
    const results = runMonths(p, rules, months);
    expect(results.map((r) => r.monthNumber)).toEqual([1, 2, 3]);
    expect(results.map((r) => share(r, "m"))).toEqual([c(1), c(2), c(3)]);
    expect(results.map((r) => share(r, "y"))).toEqual([c(1), c(3), c(3)]);
    expect(results.map((r) => share(r, "l"))).toEqual([c(1), c(3), c(6)]);
  });
});

describe("micro-entreprise mode", () => {
  it("splits profit before contributions: URSSAF is the owner's alone", () => {
    const f = fig(1000, { contributions: c(261), received: c(1000) });
    const r = month(project({ micro: true }), "2025-01", f, [percent("a", "50")]);
    expect(r.profit).toBe(c(1000));
    expect(share(r, "a")).toBe(c(500));
    expect(r.owner).toBe(c(500)); // the owner's After URSSAF is this minus the 261 of contributions
  });

  it("carries a negative `available` forward, the owner's contributions included (a real micro-entreprise case)", () => {
    // May: a €29.76 ad. July: €17.85 of revenue, €4.61 of contributions. August: €73.01, €18.84.
    const rule = [formula("f", "available / (2 - 32%)")];
    const p = project({ micro: true, startMonth: "2026-05" });
    const [may, jun, jul, aug] = runMonths(p, rule, [
      { month: "2026-05", figures: fig(0, { expenses: c("29.76") }) },
      { month: "2026-06", figures: fig(0) },
      { month: "2026-07", figures: fig("17.85", { contributions: c("4.61"), received: c("17.85") }) },
      { month: "2026-08", figures: fig("73.01", { contributions: c("18.84"), received: c("73.01") }) },
    ]) as [MonthResult, MonthResult, MonthResult, MonthResult];
    expect([may.state.carriedShortfall, jun.state.carriedShortfall, jul.state.carriedShortfall, aug.state.carriedShortfall]).toEqual([c("29.76"), c("29.76"), c("16.52"), 0n]);
    expect([may.available, jul.available, aug.available]).toEqual([0n, 0n, c("37.65")]);
    expect(share(jul, "f")).toBe(0n);
    expect(share(aug, "f")).toBe(c("22.41")); // 37.65 / 1.68 = 22.410…
    // Over May–August both keep the same, to the cent of rounding: the ad and its contributions came back first.
    const owner = [may, jun, jul, aug].reduce((t, r) => t + r.owner, 0n) - c("4.61") - c("18.84");
    expect(owner).toBe(c("15.24")); // her 22.41 × 0.68 = 15.2388 → 15.24: the same
  });

  it("leaves `available` at 0 outside micro mode", () => {
    expect(month(project(), "2025-01", fig(1000), []).available).toBe(0n);
    expect(() => month(project(), "2025-01", fig(1000), [formula("a", "available * 10%")])).toThrow(RuleError);
  });

  it("exposes received and contributions to formulas, only in micro mode", () => {
    const f = fig(1000, { contributions: c(261), received: c(900) });
    const r = month(project({ micro: true }), "2025-01", f, [formula("a", "received * 10% + contributions * 0%")]);
    expect(share(r, "a")).toBe(c(90));
    expect(() => month(project(), "2025-01", f, [formula("a", "received * 10%")])).toThrow(RuleError);
    const company = month(project(), "2025-01", f, [percent("a", "50")]);
    expect(company.profit).toBe(c(1000)); // contributions ignored outside micro mode
  });
});

describe("errors", () => {
  it("name the partner and month when a formula fails", () => {
    try {
      month(project(), "2025-03", fig(100), [formula("sam", "distributable - 99999")]);
      throw new Error("expected RuleError");
    } catch (e) {
      expect(e).toBeInstanceOf(RuleError);
      const err = e as RuleError;
      expect(err.partnerId).toBe("sam");
      expect(err.month).toBe("2025-03");
      expect(err.cause.code).toBe("negative_result");
    }
    expect(() => month(project(), "2025-01", fig(100), [formula("a", "net / taxes")])).toThrow(/Divide by zero/);
  });
});

describe("previewScope", () => {
  it("feeds the Split drawer the same numbers the month ran with", () => {
    const f = fig(1000, { fees: c(100), expenses: c(200) });
    const r = month(project(), "2025-02", f, [percent("a", "50")]);
    const scope = previewScope(project(), r, f);
    expect(evaluateAmount(compile("net * 10%"), scope).toFixed(2)).toBe("90.00");
    expect(evaluateAmount(compile("remaining"), scope).toFixed(2)).toBe("350.00"); // a new partner after a's 50%
    expect(evaluateAmount(compile("remaining"), previewScope(project(), r, f, "a")).toFixed(2)).toBe("700.00"); // editing a
    expect(evaluateAmount(compile("month"), scope).toFixed(0)).toBe("2");
  });
});

describe("balance invariant over a mixed year", () => {
  it("Σ partner totals + owner = profit for every month, every loss rule", () => {
    const profits = [500, -200, 1200, -50, 0, 300, 2500, -900, 100, 700, 50, 1000];
    const rules = [percent("a", "40", "profit", 0), formula("b", "tier(remaining, 500, 20%, 10%)", 1), formula("c", "min(remaining * 50%, 300)", 2)];
    for (const lossRule of ["carry_forward", "share_losses", "owner_absorbs"] as const) {
      for (const reimburseFirst of [false, true]) {
        const months = profits.map((p, i) => ({
          month: `2025-${String(i + 1).padStart(2, "0")}`,
          figures: fig(0, { gross: c(p), paidByPartner: i % 3 === 0 ? { a: c(30) } : {} }),
        }));
        const results = runMonths(project({ lossRule, reimburseFirst }), rules, months);
        for (const r of results) assertBalanced(r);
      }
    }
  });
});
