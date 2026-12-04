import { describe, expect, it } from "vitest";
import { addDays, day, type Day } from "./calendar";
import { buildCards, buildToday, type CardsInput, type SeriesInput } from "./home";
import { zero, type Totals } from "./metrics";
import { presetRange, previousRange } from "./ranges";

const settings = { locale: "en-US" as const, currency: "USD", timeZone: "UTC" };
const today = day(2025, 10, 6);
const now = new Date("2025-10-06T15:30:00Z"); // Home: 3:30 PM
const t = (over: Partial<Totals>): Totals => ({ ...zero(), ...over });

/** Home: $1,260.00 gross today, $1,221.66 net, nothing the week before. */
const s1Daily = new Map<Day, Totals>([[today, t({ gross: 126_000n, net: 122_166n, fees: 3_834n })]]);

function input(over: Partial<CardsInput> = {}): CardsInput {
  const range = presetRange("7d", today);
  const prev = previousRange(range, "period");
  const current: SeriesInput = { range, granularity: "day", daily: s1Daily, byMinute: null };
  return {
    now,
    today,
    current,
    previous: prev ? { range: prev, granularity: "day", daily: new Map(), byMinute: null } : null,
    mrr: [],
    empty: false,
    hasExpenses: false,
    settings,
    cards: ["gross", "net", "profit", "expenses", "take", "mrr"],
    hrefs: { gross: "/revenue?tab=all&range=7d" },
    ...over,
  };
}

describe("overview cards", () => {
  it("read like Home's Gross volume card", () => {
    const [gross] = buildCards(input());
    expect(gross?.title).toBe("Gross volume");
    expect(gross?.tooltip).toBe("Sales before refunds, fees and taxes.");
    expect(gross?.value).toBe("$1,260.00");
    expect(gross?.comparison).toBe("$0.00 previous period");
    expect(gross?.ticks.map((x) => x.label)).toEqual(["$1.5K", "$1.0K", "$500", "$0"]);
    expect(gross?.ticks.map((x) => x.y)).toEqual([0, 1 / 3, 2 / 3, 1].map((y) => expect.closeTo(y, 10)));
    expect(gross?.xLabels).toEqual(["Sep 30", "Oct 6"]);
    expect(gross?.points).toHaveLength(7);
    expect(gross?.points[6]).toMatchObject({ x: 1, label: "Oct 6", value: "$1,260.00", previous: "$0.00 previous period" });
    expect(gross?.points[6]?.y).toBeCloseTo(1 - 126_000 / 150_000);
    expect(gross?.line?.startsWith("M0 100L")).toBe(true);
    expect(gross?.previousLine).toBe("M0 100L16.667 100L33.333 100L50 100L66.667 100L83.333 100L100 100");
    expect(gross?.href).toBe("/revenue?tab=all&range=7d");
  });

  it("derive Net volume, Profit and Your take; Expenses reads — until expenses exist", () => {
    const cards = buildCards(input());
    expect(cards.map((c) => [c.key, c.value])).toEqual([
      ["gross", "$1,260.00"],
      ["net", "$1,221.66"],
      ["profit", "$1,221.66"],
      ["expenses", "—"],
      ["take", "$1,221.66"],
      ["mrr", "$0.00"],
    ]);
    expect(cards[3]).toMatchObject({ empty: true, line: null, comparison: null, points: [] });
    const withExpenses = buildCards(input({ hasExpenses: true, current: { ...input().current, daily: new Map([[today, t({ gross: 126_000n, net: 122_166n, expenses: 10_000n, shared: 500n, partner: 50_000n })]]) } }));
    expect(withExpenses.map((c) => c.value)).toEqual(["$1,260.00", "$1,221.66", "$1,116.66", "$105.00", "$616.66", "$0.00"]);
  });

  it("read — for MRR alone when it couldn't be computed", () => {
    const cards = buildCards(input({ mrr: null }));
    expect(cards.find((c) => c.key === "mrr")?.value).toBe("—");
    expect(cards.find((c) => c.key === "gross")?.value).toBe("$1,260.00");
  });

  it("read — everywhere before anything has synced", () => {
    const cards = buildCards(input({ empty: true }));
    expect(cards.every((c) => c.value === "—" && c.line === null)).toBe(true);
  });

  it("show expenses before any source has synced, since they are typed in", () => {
    const daily = new Map([[today, t({ expenses: 4_900n })]]);
    const cards = buildCards(input({ empty: true, hasExpenses: true, current: { ...input().current, daily } }));
    expect(cards.map((c) => c.value)).toEqual(["—", "—", "—", "$49.00", "—", "—"]);
  });

  it("drop the comparison when Compare is off", () => {
    const [gross] = buildCards(input({ previous: null }));
    expect(gross?.comparison).toBeNull();
    expect(gross?.previousLine).toBeNull();
    expect(gross?.points[0]?.previous).toBeNull();
  });

  it("show MRR as a level: the value at the end of each bucket, now for today", () => {
    const DAY = 86_400_000;
    const sept30 = Date.parse("2025-09-30T00:00:00Z");
    const mrr = [
      { start: sept30 - 30 * DAY, end: null, monthly: 2_900n }, // running all along
      { start: sept30 + 3 * DAY + 3_600_000, end: null, monthly: 2_417n }, // started Oct 3, 1:00 AM
      { start: sept30 - 40 * DAY, end: sept30 - 10 * DAY, monthly: 999n }, // ended before the range
    ];
    const card = buildCards(input({ mrr, cards: ["mrr"] }))[0];
    expect(card?.value).toBe("$53.17");
    expect(card?.comparison).toBe("$29.00 previous period"); // at the end of Sep 29
    expect(card?.points.map((p) => p.value)).toEqual(["$29.00", "$29.00", "$29.00", "$53.17", "$53.17", "$53.17", "$53.17"]);
  });

  it("draw one day by the hour and stop at now", () => {
    const range = presetRange("today", today);
    const byMinute = new Map<number, Totals>([[9 * 60 + 12, t({ gross: 126_000n, net: 122_166n })]]);
    const [gross] = buildCards(input({ current: { range, granularity: "hour", daily: new Map(), byMinute }, previous: null, cards: ["gross"] }));
    expect(gross?.points).toHaveLength(24);
    expect(gross?.xLabels).toEqual(["12:00 AM", "11:59 PM"]);
    expect(gross?.points[9]).toMatchObject({ label: "9:00 AM", value: "$1,260.00" });
    expect(gross?.points[15]?.y).not.toBeNull();
    expect(gross?.points[16]?.y).toBeNull(); // 4:00 PM hasn't happened
    expect(gross?.value).toBe("$1,260.00");
  });

  it("label weekly and monthly buckets with their dates", () => {
    const range = { preset: null, start: addDays(today, -27), end: today };
    const [gross] = buildCards(input({ current: { range, granularity: "week", daily: s1Daily, byMinute: null }, previous: null, cards: ["gross"] }));
    expect(gross?.points.map((p) => p.label)).toEqual(["Sep 9 – 15", "Sep 16 – 22", "Sep 23 – 29", "Sep 30 – Oct 6"]);
    expect(gross?.points[3]?.value).toBe("$1,260.00");
  });

  it("keep negative days below a zero gridline", () => {
    const daily = new Map<Day, Totals>([
      [addDays(today, -1), t({ net: -2_900n })],
      [today, t({ gross: 500n, net: 480n })],
    ]);
    const [net] = buildCards(input({ current: { ...input().current, daily }, previous: null, cards: ["net"] }));
    expect(net?.ticks.map((x) => x.label)).toEqual(["$20", "$0", "−$20", "−$40"]);
    expect(net?.value).toBe("−$24.20");
  });
});

describe("Today", () => {
  const byMinute = {
    today: new Map<number, Totals>([[9 * 60 + 12, t({ gross: 126_000n, net: 122_166n })]]),
    yesterday: new Map<number, Totals>([
      [10 * 60, t({ gross: 10_000n, net: 9_000n })],
      [18 * 60, t({ gross: 5_000n, net: 4_500n })],
    ]),
    week: new Map<number, Totals>(),
  };
  const data = buildToday({ now, today, byMinute, empty: false, syncing: false, settings });

  it("knows where now is in the day", () => {
    expect(data.nowMinute).toBe(15 * 60 + 30);
    expect(data.dayMinutes).toBe(1440);
    expect(data.dayStart).toBe(Date.parse("2025-10-06T00:00:00Z"));
  });

  it("gives today so far and each comparison day by the same time", () => {
    expect(data.metrics.gross.atNow).toEqual({ today: "126000", yesterday: "10000", week: "0" });
    expect(data.metrics.net.atNow.today).toBe("122166");
    expect(data.metrics.profit.atNow.today).toBe("122166");
  });

  it("draws today up to now and comparison days in full", () => {
    expect(data.metrics.gross.today.minutes.at(-1)).toBe(930);
    expect(data.metrics.gross.today.values.at(-1)).toBe("126000");
    expect(data.metrics.gross.yesterday.minutes).toHaveLength(25);
    expect(data.metrics.gross.yesterday.values.at(-1)).toBe("15000");
  });

  it("measures DST days in the workspace timezone", () => {
    const paris = buildToday({ now: new Date("2026-10-25T14:00:00Z"), today: day(2026, 10, 25), byMinute, empty: false, syncing: true, settings: { ...settings, timeZone: "Europe/Paris" } });
    expect(paris.dayMinutes).toBe(1500);
    expect(paris.nowMinute).toBe(16 * 60); // 15:00 CET is 16 hours in on the 25-hour day
    expect(paris.syncing).toBe(true);
  });
});
