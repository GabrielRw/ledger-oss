import { describe, expect, it } from "vitest";
import type { Project } from "@/db/schema";
import { computeMonth, INITIAL_STATE, type MonthFigures, type RuleVersion } from "@/engine";
import { type PayoutRow } from "@/payouts/store";
import { dueItems, owedBalances, payoutStatus, statusOf } from "@/payouts/due";
import { decodeFigures, decodeResult, decodeState, encodeFigures, encodeResult, encodeState } from "./codec";
import { locksOf } from "./months";
import type { ProjectRun } from "./run";
import { splitByMonth } from "./by-month";
import { monthSteps, rateTenths } from "./steps";
import { splitSummary } from "./summary";

const settings = { startMonth: "2026-09", lossRule: "carry_forward" as const, reimburseFirst: true, micro: false, minorDigits: 2 };
const fig = (gross: bigint, over: Partial<MonthFigures> = {}): MonthFigures => ({ gross, refunds: 0n, fees: 0n, taxes: 0n, expenses: 0n, shared: 0n, mrr: 0n, ...over });
const SAM = "00000000-0000-4000-8000-0000000000aa";
const LEE = "00000000-0000-4000-8000-0000000000bb";
const v = (partnerId: string, percent: string, from = "2026-09"): RuleVersion => ({ id: `${partnerId}-${from}`, partnerId, position: partnerId === SAM ? 0 : 1, effectiveFrom: from, rule: { type: "percent", basis: "profit", percent } });

function run(months: { month: string; figures: MonthFigures; closed: boolean }[], versions: RuleVersion[]): ProjectRun {
  let state = INITIAL_STATE;
  const rows = months.map((m) => {
    const result = computeMonth(settings, m.month, m.figures, versions.filter((x) => x.effectiveFrom <= m.month).map((x) => ({ partnerId: x.partnerId, ruleVersionId: x.id, position: x.position, rule: x.rule })), state);
    state = result.state;
    return { ...m, result, error: null };
  });
  const project = { id: "p1", name: "Habit" } as Project;
  const partners = [SAM, LEE].map((id, position) => ({ partner: { id, name: id === SAM ? "Sam" : "Lee" } as never, position }));
  return { project, settings, versions, partners, months: rows };
}

describe("closed months keep their numbers to the cent", () => {
  it("round-trips figures, results and state through JSON", () => {
    const f = fig(12_345n, { expenses: 999n, paidByPartner: { [SAM]: 999n } });
    const r = computeMonth(settings, "2026-09", f, [{ partnerId: SAM, ruleVersionId: "x", position: 0, rule: { type: "percent", basis: "profit", percent: "33.33" } }]);
    const json = JSON.parse(JSON.stringify({ f: encodeFigures(f), r: encodeResult(r), s: encodeState(r.state) }));
    expect(decodeFigures(json.f)).toEqual(f);
    expect(decodeResult(json.r, decodeState(json.s))).toEqual(r);
  });

  it("finds the next open month after a run of closed ones", () => {
    const locks = locksOf(new Set(["2026-07", "2026-08"]));
    expect(locks.isClosed("2026-08")).toBe(true);
    expect(locks.openFrom("2026-07")).toBe("2026-09");
    expect(locks.openFrom("2026-10")).toBe("2026-10");
  });
});

describe("payouts", () => {
  const r = run(
    [
      { month: "2026-09", figures: fig(10_000n), closed: true },
      { month: "2026-10", figures: fig(4_000n), closed: false },
    ],
    [v(SAM, "50"), v(LEE, "40")],
  );
  const paid = (amount: bigint, period: string | null): PayoutRow =>
    ({ id: `${amount}`, partnerId: SAM, projectId: "p1", period, amount, partnerName: "Sam", projectName: "Habit", proofName: null }) as unknown as PayoutRow;

  it("list closed months as due until paid, partial in between", () => {
    expect(statusOf(5_000n, 0n)).toBe("due");
    expect(statusOf(5_000n, 2_000n)).toBe("partial");
    expect(statusOf(5_000n, 5_000n)).toBe("paid");
    const items = dueItems(new Map([["p1", r]]), [paid(2_000n, "2026-09")]);
    expect(items.map((i) => [i.partnerName, i.month, i.due, i.paid, i.remaining, i.status])).toEqual([
      ["Lee", "2026-09", 4_000n, 0n, 4_000n, "due"],
      ["Sam", "2026-09", 5_000n, 2_000n, 3_000n, "partial"],
    ]);
    expect(payoutStatus(items, { partnerId: SAM, projectId: "p1", period: "2026-09" })).toBe("partial");
    expect(payoutStatus(items, { partnerId: SAM, projectId: "p1", period: null })).toBe("paid");
  });

  it("owe every month so far, open ones included, minus what was paid", () => {
    const owed = owedBalances(new Map([["p1", r]]), [paid(2_000n, "2026-09")]);
    expect(owed.get(`${SAM}|p1`)).toMatchObject({ accrued: 7_000n, paid: 2_000n, owed: 5_000n });
    expect(owed.get(`${LEE}|p1`)).toMatchObject({ accrued: 5_600n, paid: 0n, owed: 5_600n });
  });

  it("summarize the split as the Projects table shows it", () => {
    expect(splitSummary(r, "2026-10")).toBe("You 10 · Sam 50 · Lee 40");
    const formula = { ...r, versions: [...r.versions, { id: "f", partnerId: LEE, position: 1, effectiveFrom: "2026-10", rule: { type: "formula" as const, formula: "net * 10%" } }] };
    expect(splitSummary(formula, "2026-10")).toBe("You · Sam · Lee");
    expect(splitSummary({ ...r, partners: [], versions: [] }, "2026-10")).toBe("You 100");
  });
});

describe("split by month", () => {
  const r = run(
    [
      { month: "2026-08", figures: fig(2_000n, { fees: 500n }), closed: true },
      { month: "2026-09", figures: fig(10_000n, { fees: 1_000n, taxes: 500n, expenses: 1_500n }), closed: false },
      { month: "2026-10", figures: fig(4_000n), closed: false },
    ],
    [v(SAM, "50"), v(LEE, "40")],
  );

  it("gives each month's gross, net, profit and every person's share, newest first", () => {
    const { rows } = splitByMonth(r, "2026-09", "2026-10");
    expect(rows.map((x) => [x.month, x.gross, x.net, x.profit, x.partners?.get(SAM), x.partners?.get(LEE), x.owner])).toEqual([
      ["2026-10", 4_000n, 4_000n, 4_000n, 2_000n, 1_600n, 400n],
      ["2026-09", 10_000n, 8_500n, 7_000n, 3_500n, 2_800n, 700n],
    ]);
  });

  it("totals the range, and the shares add up to its profit", () => {
    const { total } = splitByMonth(r, "2026-01", "2026-12");
    expect([total.gross, total.net, total.profit, total.partners?.get(SAM), total.partners?.get(LEE), total.owner]).toEqual([16_000n, 14_000n, 12_500n, 5_500n, 4_400n, 2_600n]); // the rules start in September: August is all yours
    expect((total.partners?.get(SAM) ?? 0n) + (total.partners?.get(LEE) ?? 0n) + (total.owner ?? 0n)).toBe(total.profit);
  });

  it("micro mode: contributions come off the owner's column only", () => {
    const micro = { ...r, settings: { ...r.settings, micro: true }, months: r.months.map((m) => ({ ...m, figures: { ...m.figures, contributions: m.figures.gross / 4n } })) };
    const { rows, total } = splitByMonth(micro, "2026-09", "2026-10");
    expect(rows.map((x) => [x.month, x.partners?.get(SAM), x.partners?.get(LEE), x.contributions, x.owner])).toEqual([
      ["2026-10", 2_000n, 1_600n, 1_000n, 400n - 1_000n], // shares as before; the owner carries URSSAF
      ["2026-09", 3_500n, 2_800n, 2_500n, 700n - 2_500n],
    ]);
    expect((total.partners?.get(SAM) ?? 0n) + (total.partners?.get(LEE) ?? 0n) + total.contributions + (total.owner ?? 0n)).toBe(total.profit);
  });

  it("leaves shares unknown when a formula failed", () => {
    const failed = { ...r, months: r.months.map((m) => (m.month === "2026-10" ? { ...m, result: null } : m)) };
    const { rows, total } = splitByMonth(failed, "2026-09", "2026-10");
    expect(rows[0]).toMatchObject({ month: "2026-10", gross: 4_000n, net: 4_000n, profit: 4_000n, partners: null, owner: null });
    expect(total).toMatchObject({ gross: 14_000n, partners: null, owner: null });
  });
});

describe("month steps", () => {
  const r = run(
    [
      { month: "2026-09", figures: fig(10_000n, { refunds: 1_000n, fees: 2_000n, expenses: 1_500n }), closed: false },
      { month: "2026-10", figures: fig(4_000n, { expenses: 1_000n, paidByPartner: { [SAM]: 1_000n } }), closed: false },
    ],
    [v(SAM, "50"), v(LEE, "40")],
  );
  const sumAfterProfit = (steps: ReturnType<typeof monthSteps>) => {
    const i = steps.findIndex((s) => s.kind === "profit");
    return steps.slice(i, -1).reduce((t, s) => t + s.amount, 0n);
  };

  it("run from what customers paid to what the owner keeps, adding up", () => {
    const steps = monthSteps(r, r.months[0] as never);
    expect(steps.map((s) => [s.kind, s.amount])).toEqual([
      ["gross", 10_000n], ["refunds", -1_000n], ["fees", -2_000n], ["net", 7_000n], ["expenses", -1_500n], ["profit", 5_500n],
      ["partner", -2_750n], ["partner", -2_200n], ["keep", 550n],
    ]);
    expect(sumAfterProfit(steps)).toBe(steps.at(-1)?.amount);
  });

  it("add back what a partner paid themselves, which their total repays", () => {
    const steps = monthSteps(r, r.months[1] as never);
    expect(steps.find((s) => s.kind === "partnerPaid")?.amount).toBe(1_000n);
    expect(sumAfterProfit(steps)).toBe(steps.at(-1)?.amount);
  });

  it("micro mode: contributions come off the owner's line only", () => {
    const micro = { ...r, settings: { ...r.settings, micro: true }, months: r.months.map((m) => ({ ...m, figures: { ...m.figures, contributions: 1_841n, received: 7_000n } })) };
    const steps = monthSteps(micro, micro.months[0] as never);
    expect(steps.slice(-2).map((s) => [s.kind, s.amount])).toEqual([["contributions", -1_841n], ["keep", 550n - 1_841n]]);
    expect(sumAfterProfit(steps)).toBe(steps.at(-1)?.amount);
    expect(rateTenths(1_841n, 7_000n)).toBe(263n);
    expect(rateTenths(0n, 0n)).toBeNull();
  });
});
