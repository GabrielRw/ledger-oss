import { monthlyRecurring } from "@/ingest/types";

/**
 * Home metrics (DESIGN.md §7 Home, §8 Tooltips; SPEC.md → Money logic).
 * Everything is in base-currency minor units (`bigint`), summed per day or
 * per hour by the loader, then per bucket here.
 *
 *   net    = gross − refunds − fees − taxes   (Σ net of every entry)
 *   profit = net − expenses − shared
 *   take   = profit − partner shares           (micro mode: − contributions too)
 *   after  = net − contributions               (micro mode: After URSSAF)
 *
 * URSSAF is the owner's alone: partners split profit before contributions,
 * so contributions come off Your take and After URSSAF, never off Profit.
 *
 * Contributions are summed exactly, in millionths of a minor unit (every rate
 * has at most three decimals, so received × rate is exact at that scale), and
 * rounded once per figure shown.
 */

export type Totals = {
  /** Sales before refunds, fees and taxes: sale and renewal entries. */
  gross: bigint;
  /** Σ net of every entry: sales net of fees and taxes, refunds, disputes, Stripe fees, adjustments. */
  net: bigint;
  /** Refunds and lost disputes, negative. */
  refunds: bigint;
  fees: bigint;
  taxes: bigint;
  /** Expenses assigned to the project (Milestone 4). */
  expenses: bigint;
  /** The project's slice of shared expenses (Milestone 4). */
  shared: bigint;
  /** Partner shares from the split engine (Milestone 5). */
  partner: bigint;
  /** Micro mode: revenue received (store proceeds or price, Stripe charges). */
  received: bigint;
  /** Micro mode: URSSAF contributions on it, exact, in CONTRIBUTION_SCALE units. Read with contributionCents. */
  contributions: bigint;
  /** One partner's cards (project page): their split total, what to pay them. */
  pay: bigint;
  /** What they keep after their own rate, exact, in CONTRIBUTION_SCALE units (keptScaled). */
  kept: bigint;
};

export const ZERO: Totals = { gross: 0n, net: 0n, refunds: 0n, fees: 0n, taxes: 0n, expenses: 0n, shared: 0n, partner: 0n, received: 0n, contributions: 0n, pay: 0n, kept: 0n };

/** Contributions carry six more digits than money, so sums stay exact until shown. */
export const CONTRIBUTION_SCALE = 1_000_000n;

/** Exact scaled contributions → minor units, half away from zero: the one rounding they get. */
export function contributionCents(scaled: bigint): bigint {
  const half = CONTRIBUTION_SCALE / 2n;
  return scaled >= 0n ? (scaled + half) / CONTRIBUTION_SCALE : -((-scaled + half) / CONTRIBUTION_SCALE);
}

/**
 * Contributions round once per calendar month, as they are declared and as
 * the Split tab shows them, not once over a whole range. Each month's exact
 * remainder moves onto its last day in the series, so any run of whole
 * months sums to whole cents (`monthOf` names a day's month).
 */
export function roundContributionsByMonth<D>(daily: ReadonlyMap<D, Totals>, monthOf: (day: D) => string): Map<D, Totals> {
  const out = new Map(daily);
  const months = new Map<string, { last: D; scaled: bigint }>();
  for (const [day, t] of daily) {
    const key = monthOf(day);
    const m = months.get(key);
    months.set(key, { last: !m || day > m.last ? day : m.last, scaled: (m?.scaled ?? 0n) + t.contributions });
  }
  for (const { last, scaled } of months.values()) {
    const delta = contributionCents(scaled) * CONTRIBUTION_SCALE - scaled;
    const t = out.get(last);
    if (t && delta !== 0n) out.set(last, { ...t, contributions: t.contributions + delta });
  }
  return out;
}

/**
 * What a partner keeps of `amount` after their own rate (a percent with up to
 * three decimals, "32"), exact in CONTRIBUTION_SCALE units so a range rounds
 * once: amount × (100 − rate) / 100.
 */
export function keptScaled(amount: bigint, ratePercent: string): bigint {
  const [whole = "0", frac = ""] = ratePercent.split(".");
  const milli = BigInt(whole) * 1000n + BigInt((frac + "000").slice(0, 3));
  return (amount * (100_000n - milli) * CONTRIBUTION_SCALE) / 100_000n;
}

export function zero(): Totals {
  return { ...ZERO };
}

export function addTotals(a: Totals, b: Totals): Totals {
  return {
    gross: a.gross + b.gross,
    net: a.net + b.net,
    refunds: a.refunds + b.refunds,
    fees: a.fees + b.fees,
    taxes: a.taxes + b.taxes,
    expenses: a.expenses + b.expenses,
    shared: a.shared + b.shared,
    partner: a.partner + b.partner,
    received: a.received + b.received,
    contributions: a.contributions + b.contributions,
    pay: a.pay + b.pay,
    kept: a.kept + b.kept,
  };
}

/** Metrics that add up over time, as opposed to MRR, which is a level. */
export type FlowMetric = "gross" | "net" | "profit" | "expenses" | "take" | "received" | "contributions" | "after" | "pay" | "keeps";
export type MetricKey = FlowMetric | "mrr";

/** The six default cards, in Home order (DESIGN.md §5: row two is Expenses · Your take · MRR). */
export const DEFAULT_CARDS: readonly MetricKey[] = ["gross", "net", "profit", "expenses", "take", "mrr"];

/** Micro mode: sales by sale date, the contributions they will cost and what's left after them; Expenses; then Profit (before URSSAF, what partners split) and Your take (after it). */
export const MICRO_CARDS: readonly MetricKey[] = ["gross", "net", "contributions", "after", "expenses", "profit", "take", "mrr"];

/** The Today block's selector (DESIGN.md §6 Today metric). */
export const TODAY_METRICS: readonly FlowMetric[] = ["gross", "net", "profit"];

export function flowValue(metric: FlowMetric, t: Totals): bigint {
  switch (metric) {
    case "gross":
      return t.gross;
    case "net":
      return t.net;
    case "profit":
      return t.net - t.expenses - t.shared;
    case "expenses":
      return t.expenses + t.shared;
    case "take":
      return t.net - t.expenses - t.shared - contributionCents(t.contributions) - t.partner;
    case "received":
      return t.received;
    case "contributions":
      return contributionCents(t.contributions);
    case "after":
      return t.net - contributionCents(t.contributions);
    case "pay":
      return t.pay;
    case "keeps":
      return contributionCents(t.kept);
  }
}

export function sumTotals(list: readonly Totals[]): Totals {
  return list.reduce(addTotals, zero());
}

/* ----------------------------------- MRR ----------------------------------- */

/** A stretch of time during which a subscription adds `monthly` to MRR. `end` is exclusive; null = still running. */
export type MrrSpan = { start: number; end: number | null; monthly: bigint };

/** MRR at an instant: every span running at `at`. */
export function mrrAt(spans: readonly MrrSpan[], at: number): bigint {
  let total = 0n;
  for (const s of spans) if (s.start <= at && (s.end === null || at < s.end)) total += s.monthly;
  return total;
}

export type StripeSubscriptionFacts = {
  status: string;
  amount: bigint;
  interval: string;
  intervalCount: number;
  startedAt: Date | null;
  trialEnd: Date | null;
  endedAt: Date | null;
  canceledAt: Date | null;
  currentPeriodEnd: Date | null;
};

const NEVER_PAID = new Set(["incomplete", "incomplete_expired"]);
const STOPPED = new Set(["canceled", "unpaid", "paused"]);

/**
 * A Stripe subscription's MRR lifetime: from billing start (or trial end)
 * until it ended. `toBase` converts its monthly amount to the base currency.
 * Without a status history, an unpaid or paused subscription is taken to have
 * stopped at the end of its current period.
 */
export function stripeMrrSpan(sub: StripeSubscriptionFacts, toBase: (amount: bigint) => bigint, now: number): MrrSpan | null {
  if (NEVER_PAID.has(sub.status)) return null;
  const monthly = toBase(monthlyRecurring(sub.amount, sub.interval, sub.intervalCount));
  if (monthly === 0n) return null;
  const startedAt = sub.startedAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const trialEnd = sub.trialEnd?.getTime() ?? Number.NEGATIVE_INFINITY;
  if (sub.status === "trialing" && trialEnd === Number.NEGATIVE_INFINITY) return null;
  const start = Math.max(startedAt, trialEnd);
  let end: number | null = sub.endedAt?.getTime() ?? null;
  if (end === null && STOPPED.has(sub.status)) {
    end =
      sub.status === "canceled"
        ? (sub.canceledAt?.getTime() ?? sub.currentPeriodEnd?.getTime() ?? now)
        : Math.min(sub.currentPeriodEnd?.getTime() ?? now, now);
  }
  if (end !== null && end <= start) return null;
  return { start, end, monthly };
}

export type PeriodFacts = { periodStart: Date | null; periodEnd: Date | null; amount: bigint; status: string };

/** Standard store durations, in days, with the interval that normalises them to a month. */
const DURATIONS: readonly { days: number; interval: string; count: number }[] = [
  { days: 7, interval: "week", count: 1 },
  { days: 14, interval: "week", count: 2 },
  { days: 30.44, interval: "month", count: 1 },
  { days: 60.88, interval: "month", count: 2 },
  { days: 91.31, interval: "month", count: 3 },
  { days: 182.62, interval: "month", count: 6 },
  { days: 365.25, interval: "year", count: 1 },
];

/** The store duration closest to a period, on a log scale (a 31-day month is a month, not 2 weeks). */
export function periodInterval(days: number): { interval: string; count: number } {
  let best = DURATIONS[0] as (typeof DURATIONS)[number];
  for (const d of DURATIONS) if (Math.abs(Math.log(days / d.days)) < Math.abs(Math.log(days / best.days))) best = d;
  return { interval: best.interval, count: best.count };
}

/**
 * A store subscription period (RevenueCat purchase → expiration) as an MRR
 * span. `amount` is the price before tax in the base currency; a refunded
 * period never counted.
 */
export function periodMrrSpan(p: PeriodFacts): MrrSpan | null {
  if (!p.periodStart || !p.periodEnd || p.status === "refunded" || p.amount <= 0n) return null;
  const start = p.periodStart.getTime();
  const end = p.periodEnd.getTime();
  if (end <= start) return null;
  const { interval, count } = periodInterval((end - start) / 86_400_000);
  return { start, end, monthly: monthlyRecurring(p.amount, interval, count) };
}
