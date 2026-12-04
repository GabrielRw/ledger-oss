import { makeBuckets, type Bucket, type Granularity } from "./buckets";
import { addDays, startOfDay, type Day } from "./calendar";
import { axisLabels, intradayCumulative, linePath, niceTicks, valueAtMinute, xRatio, yRatio } from "./chart";
import { copy, lazy } from "./copy";
import { EMPTY, formatMoney, formatTime, type Locale } from "./format";
import { addTotals, flowValue, mrrAt, sumTotals, zero, type FlowMetric, type MetricKey, type MrrSpan, type Totals } from "./metrics";
import { dayLabel, dayRangeLabel, type DateRange } from "./ranges";

/**
 * Builds what Home renders from loaded totals (DESIGN.md §5–§7). Pure: the
 * page loads, this shapes. Money is formatted here, exactly, from `bigint`;
 * the client only places points.
 */

export type Settings = { locale: Locale; currency: string; timeZone: string };

/* --------------------------------- Today ---------------------------------- */

export type TodayComparison = "yesterday" | "week";

export type TodayLine = {
  /** Minutes since the day started and the cumulative value there, as exact strings. */
  minutes: number[];
  values: string[];
};

export type TodayMetricData = {
  today: TodayLine;
  yesterday: TodayLine;
  week: TodayLine;
  /** Exact values at the current minute: today so far, and each comparison day by the same time. */
  atNow: { today: string; yesterday: string; week: string };
};

export type TodayData = {
  /** Minutes into today ("now"), and the day's length (1440, or 1380/1500 around DST). */
  nowMinute: number;
  dayMinutes: number;
  /** Local start of today, for hover time labels. */
  dayStart: number;
  metrics: Record<"gross" | "net" | "profit", TodayMetricData>;
  /** No source has synced yet: values read "—". */
  empty: boolean;
  syncing: boolean;
};

export type TodayInput = {
  now: Date;
  today: Day;
  /** Per-minute totals since each day's start. */
  byMinute: { today: Map<number, Totals>; yesterday: Map<number, Totals>; week: Map<number, Totals> };
  empty: boolean;
  syncing: boolean;
  settings: Settings;
};

/**
 * Each minute's change in the metric, taken from the running totals, so the
 * line's cumulative value is the metric of everything so far, rounded once
 * (micro mode's contributions), not a sum of per-minute roundings.
 */
function metricByMinute(totals: Map<number, Totals>, metric: FlowMetric): Map<number, bigint> {
  const out = new Map<number, bigint>();
  let running = zero();
  let before = 0n;
  for (const m of [...totals.keys()].sort((a, b) => a - b)) {
    running = addTotals(running, totals.get(m) as Totals);
    const now = flowValue(metric, running);
    out.set(m, now - before);
    before = now;
  }
  return out;
}

function toLine(points: { minute: number; value: bigint }[]): TodayLine {
  return { minutes: points.map((p) => p.minute), values: points.map((p) => p.value.toString()) };
}

export function buildToday(input: TodayInput): TodayData {
  const tz = input.settings.timeZone;
  const dayStart = startOfDay(input.today, tz).getTime();
  const dayMinutes = Math.round((startOfDay(addDays(input.today, 1), tz).getTime() - dayStart) / 60_000);
  const nowMinute = Math.max(0, Math.min(dayMinutes, Math.floor((input.now.getTime() - dayStart) / 60_000)));
  const lengthOf = (d: Day) => Math.round((startOfDay(addDays(d, 1), tz).getTime() - startOfDay(d, tz).getTime()) / 60_000);

  const metric = (key: "gross" | "net" | "profit"): TodayMetricData => {
    const today = metricByMinute(input.byMinute.today, key);
    const yesterday = metricByMinute(input.byMinute.yesterday, key);
    const week = metricByMinute(input.byMinute.week, key);
    return {
      today: toLine(intradayCumulative(today, nowMinute, dayMinutes)),
      yesterday: toLine(intradayCumulative(yesterday, null, lengthOf(addDays(input.today, -1)))),
      week: toLine(intradayCumulative(week, null, lengthOf(addDays(input.today, -7)))),
      atNow: {
        today: valueAtMinute(today, nowMinute).toString(),
        yesterday: valueAtMinute(yesterday, nowMinute).toString(),
        week: valueAtMinute(week, nowMinute).toString(),
      },
    };
  };

  return {
    nowMinute,
    dayMinutes,
    dayStart,
    metrics: { gross: metric("gross"), net: metric("net"), profit: metric("profit") },
    empty: input.empty,
    syncing: input.syncing,
  };
}

/* --------------------------------- Cards ---------------------------------- */

export type CardPoint = {
  x: number;
  y: number | null;
  yPrev: number | null;
  label: string;
  value: string;
  previous: string | null;
};

export type CardModel = {
  /** The metric, or `pay:<partner id>` / `keeps:<partner id>` for a partner's cards. */
  key: string;
  title: string;
  tooltip: string | null;
  value: string;
  empty: boolean;
  comparison: string | null;
  line: string | null;
  previousLine: string | null;
  ticks: { y: number; label: string }[];
  xLabels: [string, string];
  points: CardPoint[];
  href: string | null;
};

export const CARD_TITLES: Record<MetricKey, string> = lazy(() => ({
  gross: copy.home.grossVolume,
  net: copy.home.netVolume,
  profit: copy.home.profit,
  expenses: copy.cards.expenses,
  take: copy.cards.yourTake,
  mrr: copy.cards.mrr,
  received: copy.micro.received,
  contributions: copy.micro.contributions,
  after: copy.micro.afterUrssaf,
  // A partner's cards take their name: overview.ts titles them.
  pay: copy.cards.partnerShare,
  keeps: copy.cards.partnerShare,
}));

const CARD_TOOLTIPS: Partial<Record<MetricKey, string>> = lazy(() => ({
  gross: copy.tooltips.grossVolume,
  net: copy.tooltips.netVolume,
  profit: copy.tooltips.profit,
  take: copy.tooltips.yourTake,
  mrr: copy.tooltips.mrr,
  received: copy.tooltips.received,
  contributions: copy.tooltips.contributions,
  after: copy.tooltips.afterUrssaf,
}));

export type SeriesInput = {
  range: DateRange;
  granularity: Granularity;
  /** Daily totals for day buckets; minute totals since the day's start for an hourly (one-day) range. */
  daily: Map<Day, Totals>;
  byMinute: Map<number, Totals> | null;
};

export type CardsInput = {
  now: Date;
  today: Day;
  current: SeriesInput;
  previous: SeriesInput | null;
  /** Null when MRR couldn't be computed (no FX rate for a subscription's currency): the card reads "—". */
  mrr: MrrSpan[] | null;
  /** Nothing has synced: every value but Expenses reads "—". */
  empty: boolean;
  /** Any expense recorded at all. Until then the Expenses card reads "—". */
  hasExpenses: boolean;
  settings: Settings;
  cards: readonly MetricKey[];
  hrefs: Partial<Record<MetricKey, string>>;
};

type BucketValues = { totals: (Totals | null)[]; ends: (number | null)[] };

/** Totals per bucket (null after now) and the instant each bucket ends (for MRR, a level). */
function bucketValues(series: SeriesInput, now: number, timeZone: string): { buckets: Bucket[]; values: BucketValues } {
  const buckets = makeBuckets(series.range, series.granularity);
  const totals: (Totals | null)[] = [];
  const ends: (number | null)[] = [];
  if (series.granularity === "hour") {
    const dayStart = startOfDay(series.range.start, timeZone).getTime();
    for (const b of buckets) {
      const hourStart = dayStart + (b.hour ?? 0) * 3_600_000;
      if (hourStart > now) {
        totals.push(null);
        ends.push(null);
        continue;
      }
      let t = zero();
      for (const [minute, value] of series.byMinute ?? []) {
        if (minute >= (b.hour ?? 0) * 60 && minute < ((b.hour ?? 0) + 1) * 60) t = addTotals(t, value);
      }
      totals.push(t);
      ends.push(Math.min(hourStart + 3_600_000 - 1, now));
    }
  } else {
    for (const b of buckets) {
      let t = zero();
      for (let d = b.start; d <= b.end; d = addDays(d, 1)) {
        const v = series.daily.get(d);
        if (v) t = addTotals(t, v);
      }
      totals.push(t);
      ends.push(Math.min(startOfDay(addDays(b.end, 1), timeZone).getTime() - 1, now));
    }
  }
  return { buckets, values: { totals, ends } };
}

function bucketLabel(b: Bucket, granularity: Granularity, s: Settings, today: Day): string {
  if (granularity === "hour") {
    return formatTime(new Date(startOfDay(b.start, s.timeZone).getTime() + (b.hour ?? 0) * 3_600_000), { locale: s.locale, timeZone: s.timeZone });
  }
  return b.start === b.end ? dayLabel(b.start, s.locale, today) : dayRangeLabel(b.start, b.end, s.locale, today);
}

function edgeLabels(series: SeriesInput, s: Settings, today: Day): [string, string] {
  if (series.granularity === "hour") {
    const start = startOfDay(series.range.start, s.timeZone);
    const end = new Date(startOfDay(addDays(series.range.start, 1), s.timeZone).getTime() - 60_000);
    return [formatTime(start, { locale: s.locale, timeZone: s.timeZone }), formatTime(end, { locale: s.locale, timeZone: s.timeZone })];
  }
  return [dayLabel(series.range.start, s.locale, today), dayLabel(series.range.end, s.locale, today)];
}

function valuesFor(metric: MetricKey, v: BucketValues, mrr: readonly MrrSpan[]): (bigint | null)[] {
  if (metric === "mrr") return v.ends.map((end) => (end === null ? null : mrrAt(mrr, end)));
  return v.totals.map((t) => (t === null ? null : flowValue(metric, t)));
}

function totalFor(metric: MetricKey, values: (bigint | null)[], totals: readonly (Totals | null)[]): bigint {
  if (metric === "mrr") {
    const known = values.filter((v): v is bigint => v !== null);
    return known[known.length - 1] ?? 0n;
  }
  // From the range's summed totals, not the buckets' values, so contributions round once.
  return flowValue(metric, sumTotals(totals.filter((t): t is Totals => t !== null)));
}

export function buildCards(input: CardsInput): CardModel[] {
  const s = input.settings;
  const now = input.now.getTime();
  const money = (x: bigint) => formatMoney(x, s.currency, s.locale);
  const current = bucketValues(input.current, now, s.timeZone);
  const previous = input.previous ? bucketValues(input.previous, Number.POSITIVE_INFINITY, s.timeZone) : null;
  const xLabels = edgeLabels(input.current, s, input.today);
  const labels = current.buckets.map((b) => bucketLabel(b, input.current.granularity, s, input.today));

  return input.cards.map((key): CardModel => {
    const base = { key, title: CARD_TITLES[key], tooltip: CARD_TOOLTIPS[key] ?? null, xLabels, href: input.hrefs[key] ?? null };
    // Expenses are typed in, not synced: they show as soon as there is one, sources or not.
    const nothing = key === "expenses" ? !input.hasExpenses : input.empty || (key === "mrr" && input.mrr === null);
    if (nothing) {
      return { ...base, value: EMPTY, empty: true, comparison: null, line: null, previousLine: null, ticks: [], points: [] };
    }
    const values = valuesFor(key, current.values, input.mrr ?? []);
    const prevValues = previous ? valuesFor(key, previous.values, input.mrr ?? []) : null;
    const count = values.length;
    const all = [...values, ...(prevValues ?? []).slice(0, count)].filter((v): v is bigint => v !== null);
    const ticks = niceTicks(all.reduce((a, b) => (b < a ? b : a), 0n), all.reduce((a, b) => (b > a ? b : a), 0n), s.currency);
    const tickLabels = axisLabels(ticks, s.currency, s.locale);

    const points: CardPoint[] = values.map((v, i) => {
      const p = prevValues?.[i] ?? null;
      return {
        x: xRatio(i, count),
        y: v === null ? null : yRatio(v, ticks),
        yPrev: p === null ? null : yRatio(p, ticks),
        label: labels[i] ?? "",
        value: v === null ? EMPTY : money(v),
        previous: prevValues ? copy.cards.previousPeriod(p === null ? EMPTY : money(p)) : null,
      };
    });
    const prevTotal = prevValues && previous ? totalFor(key, prevValues, previous.values.totals) : null;
    return {
      ...base,
      value: money(totalFor(key, values, current.values.totals)),
      empty: false,
      comparison: prevTotal === null ? null : copy.cards.previousPeriod(money(prevTotal)),
      line: linePath(points.map((p) => (p.y === null ? null : { x: p.x, y: p.y }))),
      previousLine: prevValues ? linePath(points.map((p) => (p.yPrev === null ? null : { x: p.x, y: p.yPrev }))) : null,
      ticks: ticks.map((t, i) => ({ y: yRatio(t, ticks), label: tickLabels[i] ?? "" })).reverse(),
      points,
    };
  });
}
