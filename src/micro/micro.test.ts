import { describe, expect, it } from "vitest";
import { Rational } from "@/engine";
import { day, isoDay } from "@/lib/calendar";
import { appleFiscalMonthOf, appleFiscalMonths, appleFiscalYearEnd, calendarStoreMonthOf, isPaidLater } from "./apple";
import { declarationPeriods, periodOf, periodsBetween, periodFromKey } from "./periods";
import { capUse, contributionsOf, levelOf, MICRO_DEFAULTS, roundCents, thresholdOn, tidy, totalRate, valueOn, type RateRow } from "./rates";

const rows: RateRow[] = MICRO_DEFAULTS.rows.map((r) => ({ ...r, validFrom: "2026-01-01" }));
const iso = (d: number) => isoDay(d as never);

describe("Apple's fiscal calendar", () => {
  it("ends each fiscal year on the last Saturday of September", () => {
    expect(iso(appleFiscalYearEnd(2025))).toBe("2025-09-27");
    expect(iso(appleFiscalYearEnd(2026))).toBe("2026-09-26");
    expect(iso(appleFiscalYearEnd(2023))).toBe("2023-09-30");
  });

  it("matches the published FY2026 months, 5-4-4 weeks a quarter, paid 33 days after each ends", () => {
    const months = appleFiscalMonths(2026).map((m) => [m.key, iso(m.start), iso(m.end)]);
    expect(months).toEqual([
      ["2025-10", "2025-09-28", "2025-11-01"],
      ["2025-11", "2025-11-02", "2025-11-29"],
      ["2025-12", "2025-11-30", "2025-12-27"],
      ["2026-01", "2025-12-28", "2026-01-31"],
      ["2026-02", "2026-02-01", "2026-02-28"],
      ["2026-03", "2026-03-01", "2026-03-28"],
      ["2026-04", "2026-03-29", "2026-05-02"],
      ["2026-05", "2026-05-03", "2026-05-30"],
      ["2026-06", "2026-05-31", "2026-06-27"],
      ["2026-07", "2026-06-28", "2026-08-01"],
      ["2026-08", "2026-08-02", "2026-08-29"],
      ["2026-09", "2026-08-30", "2026-09-26"],
    ]);
    expect(iso(appleFiscalMonths(2026)[11]?.expectedOn as number)).toBe("2026-10-29");
  });

  it("gives a 53-week year's extra week to December", () => {
    const fy2023 = appleFiscalMonths(2023);
    const dec = fy2023.find((m) => m.key === "2022-12");
    expect(dec && dec.end - dec.start + 1).toBe(35);
    expect(iso(fy2023[11]?.end as number)).toBe("2023-09-30");
  });

  it("finds the fiscal month of any day, across the year boundary", () => {
    expect(appleFiscalMonthOf(day(2026, 9, 27)).key).toBe("2026-10");
    expect(appleFiscalMonthOf(day(2026, 9, 26)).key).toBe("2026-09");
    expect(appleFiscalMonthOf(day(2026, 1, 31)).key).toBe("2026-01");
    expect(iso(calendarStoreMonthOf(day(2026, 12, 9)).expectedOn)).toBe("2027-01-15");
    expect(isPaidLater("APP_STORE")).toBe(true);
    expect(isPaidLater("STRIPE")).toBe(false);
    expect(isPaidLater(null)).toBe(false);
  });
});

describe("declaration periods", () => {
  it("are due at the end of the next month, or on the quarter dates", () => {
    expect(iso(periodOf(day(2026, 9, 14), "month").dueOn)).toBe("2026-10-31");
    expect(iso(periodOf(day(2026, 12, 1), "month").dueOn)).toBe("2027-01-31");
    expect(periodOf(day(2026, 8, 1), "quarter")).toMatchObject({ key: "2026-Q3" });
    expect(["2026-Q1", "2026-Q2", "2026-Q3", "2026-Q4"].map((k) => iso(periodFromKey(k)?.dueOn as number))).toEqual(["2026-04-30", "2026-07-31", "2026-10-31", "2027-01-31"]);
    expect(periodsBetween(day(2026, 8, 10), day(2026, 10, 2), "month").map((p) => p.key)).toEqual(["2026-08", "2026-09", "2026-10"]);
  });
});

describe("rates", () => {
  it("pick the row in force on the day, so a January change starts on Jan 1", () => {
    const next = [...rows, { kind: "contribution" as const, scope: "services_bnc", value: "26.4", validFrom: "2027-01-01" }];
    expect(valueOn(next, "contribution", "services_bnc", "2026-12-31")).toBe("26.1");
    expect(valueOn(next, "contribution", "services_bnc", "2027-01-01")).toBe("26.4");
    expect(valueOn(next, "contribution", "services_bnc", "2025-12-31")).toBeNull();
  });

  it("add CFP and, when chosen, the versement libératoire; ACRE replaces the rate until it ends", () => {
    const o = { versementLiberatoire: false, acreUntil: null };
    expect(totalRate(rows, "services_bnc", "2026-09-01", o).toFixed(2)).toBe("26.30");
    expect(totalRate(rows, "services_bnc", "2026-09-01", { ...o, versementLiberatoire: true }).toFixed(2)).toBe("28.50");
    expect(totalRate(rows, "sales_bic", "2026-09-01", { ...o, acreUntil: "2026-12-31" }).toFixed(2)).toBe("6.25");
    expect(totalRate(rows, "sales_bic", "2027-01-01", { ...o, acreUntil: "2026-12-31" }).toFixed(2)).toBe("12.40");
  });

  it("compute contributions to the cent, rounding once", () => {
    // €1,234.56 received in services BNC at 26.3%: 324.68928 → €324.69.
    expect(roundCents(contributionsOf(Rational.of(123_456n), totalRate(rows, "services_bnc", "2026-09-01", { versementLiberatoire: false, acreUntil: null })))).toBe(32_469n);
    expect(roundCents(Rational.parse("-0.5"))).toBe(-1n);
  });

  it("warn at 80% and alert at 100% of the caps", () => {
    expect(thresholdOn(rows, "revenue_cap", "services", "2026-06-01")).toBe(8_360_000n);
    expect(levelOf(6_687_999n, 8_360_000n)).toBe("ok");
    expect(levelOf(6_688_000n, 8_360_000n)).toBe("warn");
    expect(levelOf(8_360_000n, 8_360_000n)).toBe("alert");
    const use = capUse(rows, "vat_threshold", "2026-06-01", { services: 3_000_000n, sales: 0n });
    expect(use && [use.used, use.limit, levelOf(use.used, use.limit)]).toEqual([3_000_000n, 3_750_000n, "warn"]);
    const mixed = capUse(rows, "revenue_cap", "2026-06-01", { services: 1_000_000n, sales: 19_000_000n });
    expect(mixed && [mixed.used, mixed.limit]).toEqual([20_000_000n, 20_310_000n]);
  });
});

describe("periods to declare", () => {
  const keys = (since: string, today: string, every: "month" | "quarter") => declarationPeriods({ microSince: since, declareEvery: every }, day(...(today.split("-").map(Number) as [number, number, number]))).map((p) => p.key);

  it("start with the last period still due when micro mode was turned on", () => {
    // Turned on Oct 10: September is due Oct 31, so it's the first; August was due Sep 30.
    expect(keys("2026-10-10", "2026-10-10", "month")).toEqual(["2026-09", "2026-10"]);
    // Quarterly: Q3 is due Oct 31; Q2 was due Jul 31.
    expect(keys("2026-10-10", "2026-12-02", "quarter")).toEqual(["2026-Q3", "2026-Q4"]);
    // Turned on Nov 5: Q3's Oct 31 had passed, so Q4 alone.
    expect(keys("2026-11-05", "2026-11-05", "quarter")).toEqual(["2026-Q4"]);
  });

  it("run through the period in progress, across the year", () => {
    expect(keys("2026-12-15", "2027-02-03", "month")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("rate values", () => {
  it("drop trailing zeros after the point only", () => {
    expect(tidy("26.600")).toBe("26.6");
    expect(tidy("1.000")).toBe("1");
    expect(tidy("83600.00")).toBe("83600");
    expect(tidy("83600")).toBe("83600");
    expect(tidy("0.200")).toBe("0.2");
    expect(tidy("13.050")).toBe("13.05");
  });
});
