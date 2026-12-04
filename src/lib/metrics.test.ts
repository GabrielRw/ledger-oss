import { describe, expect, it } from "vitest";
import { addTotals, contributionCents, CONTRIBUTION_SCALE, flowValue, keptScaled, roundContributionsByMonth, mrrAt, periodInterval, periodMrrSpan, stripeMrrSpan, sumTotals, zero, type StripeSubscriptionFacts, type Totals } from "./metrics";

const DAY = 86_400_000;
const T0 = Date.parse("2025-09-01T00:00:00Z");

describe("flow metrics", () => {
  const t: Totals = { gross: 126_000n, net: 122_166n, refunds: -2_000n, fees: 1_834n, taxes: 0n, expenses: 10_000n, shared: 1_500n, partner: 40_000n, received: 0n, contributions: 0n, pay: 0n, kept: 0n };

  it("follow SPEC.md's money logic", () => {
    expect(flowValue("gross", t)).toBe(126_000n);
    expect(flowValue("net", t)).toBe(122_166n);
    expect(flowValue("profit", t)).toBe(122_166n - 10_000n - 1_500n);
    expect(flowValue("expenses", t)).toBe(11_500n);
    expect(flowValue("take", t)).toBe(122_166n - 11_500n - 40_000n);
  });

  it("add up exactly", () => {
    expect(addTotals(t, t).net).toBe(244_332n);
    expect(sumTotals([t, t, t]).gross).toBe(378_000n);
    expect(sumTotals([])).toEqual(zero());
    expect(flowValue("take", { ...zero(), net: -500n })).toBe(-500n); // a loss stays a loss
  });

  it("take contributions off Your take in micro mode, never off profit, rounding their exact sum once", () => {
    // €100.01 received at 26.3%: 2,630.263 cents. Three such days: 7,890.789 → 7,891, not 3 × 2,630.
    const day: Totals = { ...zero(), net: 10_001n, received: 10_001n, contributions: 10_001n * 263_000n };
    expect(day.contributions).toBe(2_630_263_000n);
    expect(flowValue("contributions", day)).toBe(2_630n);
    const three = sumTotals([day, day, day]);
    expect(flowValue("contributions", three)).toBe(7_891n);
    expect(flowValue("received", three)).toBe(30_003n);
    expect(flowValue("profit", three)).toBe(30_003n); // partners split this, before URSSAF
    expect(flowValue("take", { ...three, partner: 1_000n })).toBe(30_003n - 7_891n - 1_000n);
  });

  it("round contributions once per month, so a range adds up month by month like the Split tab", () => {
    // July 469.455 cents → 469, August 1,920.163 → 1,920: 2,389 by month; once over both, 2,389.618 → 2,390.
    const day = (c: string): Totals => ({ ...zero(), contributions: BigInt(Math.round(Number(c) * 1e6)) });
    const daily = new Map<string, Totals>([["2026-07-03", day("200.455")], ["2026-07-20", day("269")], ["2026-08-02", day("1920.163")]]);
    expect(flowValue("contributions", sumTotals([...daily.values()]))).toBe(2_390n);
    const rounded = roundContributionsByMonth(daily, (d) => d.slice(0, 7));
    expect(flowValue("contributions", sumTotals([...rounded.values()]))).toBe(2_389n);
    expect(rounded.get("2026-07-03")).toEqual(daily.get("2026-07-03")); // the remainder sits on the month's last day
  });

  it("keep a partner's share after their own rate exactly, rounding once", () => {
    // The contract's §4.4: an invoice of €1,230.95 at 32% leaves 1,230.95 × 0.68 = €837.046 → €837.05.
    expect(flowValue("keeps", { ...zero(), kept: keptScaled(123_095n, "32") })).toBe(83_705n);
    expect(flowValue("keeps", { ...zero(), kept: keptScaled(10_000n, "25.8") })).toBe(7_420n);
    expect(flowValue("keeps", { ...zero(), kept: keptScaled(10_000n, "0") })).toBe(10_000n);
    expect(flowValue("pay", { ...zero(), pay: 5_456n })).toBe(5_456n);
  });

  it("leave After URSSAF as net minus contributions, before expenses", () => {
    const sales: Totals = { ...zero(), gross: 12_000n, net: 10_001n, expenses: 500n, contributions: 10_001n * 263_000n };
    expect(flowValue("after", sales)).toBe(10_001n - 2_630n);
    expect(flowValue("profit", sales)).toBe(10_001n - 500n);
    expect(flowValue("take", sales)).toBe(flowValue("after", sales) - 500n);
  });

  it("round contributions half away from zero", () => {
    expect(contributionCents(CONTRIBUTION_SCALE / 2n)).toBe(1n);
    expect(contributionCents(CONTRIBUTION_SCALE / 2n - 1n)).toBe(0n);
    expect(contributionCents(-CONTRIBUTION_SCALE / 2n)).toBe(-1n);
    expect(contributionCents(-(CONTRIBUTION_SCALE / 2n) + 1n)).toBe(0n);
  });
});

describe("Stripe MRR spans", () => {
  const monthly: StripeSubscriptionFacts = {
    status: "active",
    amount: 2_900n,
    interval: "month",
    intervalCount: 1,
    startedAt: new Date(T0),
    trialEnd: null,
    endedAt: null,
    canceledAt: null,
    currentPeriodEnd: new Date(T0 + 30 * DAY),
  };
  const same = (x: bigint) => x;
  const now = T0 + 40 * DAY;

  it("run from billing start, normalised to a month", () => {
    expect(stripeMrrSpan(monthly, same, now)).toEqual({ start: T0, end: null, monthly: 2_900n });
    expect(stripeMrrSpan({ ...monthly, amount: 29_000n, interval: "year" }, same, now)?.monthly).toBe(2_417n);
    expect(stripeMrrSpan(monthly, (x) => (x * 9n) / 10n, now)?.monthly).toBe(2_610n); // converted to base
  });

  it("start after the trial and stop when the subscription ended", () => {
    const trial = stripeMrrSpan({ ...monthly, status: "trialing", trialEnd: new Date(T0 + 14 * DAY) }, same, now);
    expect(trial?.start).toBe(T0 + 14 * DAY);
    expect(stripeMrrSpan({ ...monthly, status: "trialing" }, same, now)).toBeNull();
    const ended = stripeMrrSpan({ ...monthly, status: "canceled", endedAt: new Date(T0 + 20 * DAY), canceledAt: new Date(T0 + 10 * DAY) }, same, now);
    expect(ended).toEqual({ start: T0, end: T0 + 20 * DAY, monthly: 2_900n });
    const noEnd = stripeMrrSpan({ ...monthly, status: "canceled", canceledAt: new Date(T0 + 10 * DAY) }, same, now);
    expect(noEnd?.end).toBe(T0 + 10 * DAY);
    const unpaid = stripeMrrSpan({ ...monthly, status: "unpaid" }, same, now);
    expect(unpaid?.end).toBe(T0 + 30 * DAY);
  });

  it("never count subscriptions that were never paid", () => {
    expect(stripeMrrSpan({ ...monthly, status: "incomplete" }, same, now)).toBeNull();
    expect(stripeMrrSpan({ ...monthly, status: "incomplete_expired" }, same, now)).toBeNull();
    expect(stripeMrrSpan({ ...monthly, amount: 0n }, same, now)).toBeNull();
  });
});

describe("store periods", () => {
  it("map period lengths to store durations", () => {
    expect(periodInterval(7)).toEqual({ interval: "week", count: 1 });
    expect(periodInterval(28)).toEqual({ interval: "month", count: 1 });
    expect(periodInterval(31)).toEqual({ interval: "month", count: 1 });
    expect(periodInterval(92)).toEqual({ interval: "month", count: 3 });
    expect(periodInterval(181)).toEqual({ interval: "month", count: 6 });
    expect(periodInterval(366)).toEqual({ interval: "year", count: 1 });
  });

  it("turn a paid period into a span, never a refunded one", () => {
    const month = { periodStart: new Date(T0), periodEnd: new Date(T0 + 30 * DAY), amount: 499n, status: "succeeded" };
    expect(periodMrrSpan(month)).toEqual({ start: T0, end: T0 + 30 * DAY, monthly: 499n });
    expect(periodMrrSpan({ ...month, periodEnd: new Date(T0 + 365 * DAY), amount: 3_999n })?.monthly).toBe(333n);
    expect(periodMrrSpan({ ...month, periodEnd: new Date(T0 + 7 * DAY), amount: 199n })?.monthly).toBe(862n); // 199 × 52 / 12
    expect(periodMrrSpan({ ...month, status: "refunded" })).toBeNull();
    expect(periodMrrSpan({ ...month, periodEnd: null })).toBeNull();
    expect(periodMrrSpan({ ...month, amount: 0n })).toBeNull();
  });

  it("add up at an instant, end exclusive", () => {
    const spans = [
      { start: T0, end: T0 + 30 * DAY, monthly: 499n },
      { start: T0 + 30 * DAY, end: T0 + 60 * DAY, monthly: 499n }, // the renewal
      { start: T0 + 10 * DAY, end: null, monthly: 2_900n },
    ];
    expect(mrrAt(spans, T0 - 1)).toBe(0n);
    expect(mrrAt(spans, T0)).toBe(499n);
    expect(mrrAt(spans, T0 + 10 * DAY)).toBe(3_399n);
    expect(mrrAt(spans, T0 + 30 * DAY)).toBe(3_399n); // renewal takes over, no double count
    expect(mrrAt(spans, T0 + 90 * DAY)).toBe(2_900n);
  });
});
