import { describe, expect, it } from "vitest";
import { allocate, validCustom } from "./allocation";
import { cleanVendor, detectDateOrder, detectDecimalMark, guessColumns, hasHeader, matchRule, parseAmount, parseDateAs, parseTypedAmount, readRows, ruleMatchFor } from "./bank";
import { day, isoDay } from "./calendar";
import { detectDelimiter, parseCsv } from "./csv";
import { fingerprintText, parseImportRows, toWire, type ImportRow } from "./import-rows";
import { duePostings, nextPostingDate, occurrenceAmount, occurrenceDate, type RecurringSpec } from "./recurrence";

describe("CSV", () => {
  it("reads quoted fields, doubled quotes, newlines in quotes, CRLF and a BOM", () => {
    const text = '﻿Date,Description,Amount\r\n2025-09-30,"Figma, Inc.",-15.00\r\n2025-10-01,"He said ""hi""\nthen left",-3.50\r\n\r\n';
    expect(parseCsv(text)).toEqual([
      ["Date", "Description", "Amount"],
      ["2025-09-30", "Figma, Inc.", "-15.00"],
      ["2025-10-01", 'He said "hi"\nthen left', "-3.50"],
    ]);
  });

  it("detects semicolons and tabs, ignoring delimiters inside quotes", () => {
    expect(detectDelimiter("Date;Libellé;Montant\n30/09/2025;\"CB FIGMA, SF\";-15,00\n01/10/2025;PRLV OVH;-6,99")).toBe(";");
    expect(detectDelimiter("a\tb\tc\n1\t2\t3")).toBe("\t");
    expect(detectDelimiter("a,b\n1,2")).toBe(",");
    expect(parseCsv("a;b\n1,5;2", ";")).toEqual([["a", "b"], ["1,5", "2"]]);
  });
});

describe("bank amounts", () => {
  it("reads both decimal conventions, signs, symbols and separators", () => {
    expect(parseAmount("-1,234.56", ".")).toBe(-123456n);
    expect(parseAmount("−1 234,56 €", ",")).toBe(-123456n);
    expect(parseAmount("1.234,56", ",")).toBe(123456n);
    expect(parseAmount("(15.00)", ".")).toBe(-1500n);
    expect(parseAmount("15.00-", ".")).toBe(-1500n);
    expect(parseAmount("$-6.99", ".")).toBe(-699n);
    expect(parseAmount("EUR 12", ",")).toBe(1200n);
    expect(parseAmount("1'234.5", ".")).toBe(123450n);
    expect(parseAmount("+3,10", ",")).toBe(310n);
    expect(parseAmount("12.000", ".")).toBe(1200n); // trailing zeros are fine
    expect(parseAmount("1.999", ".")).toBeNull(); // more decimals than cents
    expect(parseAmount("abc", ".")).toBeNull();
    expect(parseAmount("", ".")).toBeNull();
    expect(parseAmount("1500", ".", "JPY")).toBe(1500n);
  });

  it("finds the decimal mark from the column", () => {
    expect(detectDecimalMark(["-15,00", "-6,99", "1 234,56"])).toBe(",");
    expect(detectDecimalMark(["-15.00", "-6.99", "1,234.56"])).toBe(".");
    expect(detectDecimalMark(["1.234,56", "1.000"])).toBe(",");
    expect(detectDecimalMark(["1,234", "2,000"])).toBe("."); // only thousands groups: undecided, dot
  });
});

describe("bank dates", () => {
  it("reads every common order", () => {
    expect(isoDay(parseDateAs("2025-09-30", "YMD")!)).toBe("2025-09-30");
    expect(isoDay(parseDateAs("30/09/2025", "DMY")!)).toBe("2025-09-30");
    expect(isoDay(parseDateAs("09/30/2025", "MDY")!)).toBe("2025-09-30");
    expect(isoDay(parseDateAs("30.09.25", "DMY")!)).toBe("2025-09-30");
    expect(isoDay(parseDateAs("2025-09-30T14:00:00Z", "YMD")!)).toBe("2025-09-30");
    expect(parseDateAs("31/02/2025", "DMY")).toBeNull();
  });

  it("decides the order from the column, then the decimal mark, then the locale", () => {
    expect(detectDateOrder(["30/09/2025", "01/10/2025"], "en-US")).toBe("DMY");
    expect(detectDateOrder(["09/30/2025", "10/01/2025"], "fr-FR")).toBe("MDY");
    expect(detectDateOrder(["01/10/2025", "02/10/2025"], "fr-FR")).toBe("DMY");
    expect(detectDateOrder(["01/10/2025", "02/10/2025"], "en-US")).toBe("MDY");
    expect(detectDateOrder(["01/10/2025", "02/10/2025"], "en-US", ",")).toBe("DMY"); // comma decimals: a European bank
    expect(detectDateOrder(["09/30/2025"], "en-US", ",")).toBe("MDY"); // the dates still decide first
    expect(detectDateOrder(["2025-10-01"], "fr-FR")).toBe("YMD");
    expect(detectDateOrder(["Figma"], "en-US")).toBeNull();
  });
});

describe("columns and rows", () => {
  const fr = parseCsv("Date opération;Libellé;Débit;Crédit\n30/09/2025;CB FIGMA SAN FRANCISCO;15,00;\n01/10/2025;VIR CLIENT;;120,00\n02/10/2025;PRLV  OVH   SAS;6,99;\n02/10/2025;PRLV  OVH   SAS;6,99;");
  const en = parseCsv("Transaction Date,Payee,Memo,Amount\n2025-09-30,Figma,Pro plan,-15.00\n2025-10-01,Stripe Payout,,120.00");

  it("guess date, debit/credit or amount, vendor and description from headers", () => {
    expect(hasHeader(fr, "fr-FR")).toBe(true);
    expect(guessColumns(fr[0]!, fr.slice(1), "fr-FR")).toEqual({ date: 0, amount: null, debit: 2, credit: 3, vendor: 1, description: null });
    expect(guessColumns(en[0]!, en.slice(1), "en-US")).toEqual({ date: 0, amount: 3, debit: null, credit: null, vendor: 1, description: 2 });
  });

  it("guess from contents when there is no header", () => {
    const rows = parseCsv("2025-09-30,Figma,-15.00\n2025-10-01,OVH,-6.99");
    expect(hasHeader(rows, "en-US")).toBe(false);
    expect(guessColumns(["", "", ""], rows, "en-US")).toMatchObject({ date: 0, amount: 2, vendor: 1 });
  });

  it("turn bank rows into expenses: money out positive, money in left out, twins kept apart", () => {
    const map = guessColumns(fr[0]!, fr.slice(1), "fr-FR");
    const rows = readRows(fr.slice(1), { map, dateOrder: "DMY", mark: ",", currency: "EUR" });
    expect(rows.map((r) => [r.date === null ? null : isoDay(r.date), r.amount, r.vendor, r.outflow, r.occurrence])).toEqual([
      ["2025-09-30", 1500n, "CB FIGMA SAN FRANCISCO", true, 0],
      ["2025-10-01", -12000n, "VIR CLIENT", false, 0],
      ["2025-10-02", 699n, "PRLV OVH SAS", true, 0],
      ["2025-10-02", 699n, "PRLV OVH SAS", true, 1],
    ]);
    const signed = readRows(en.slice(1), { map: guessColumns(en[0]!, en.slice(1), "en-US"), dateOrder: "YMD", mark: ".", currency: "USD" });
    expect(signed.map((r) => [r.amount, r.vendor, r.description, r.outflow])).toEqual([
      [1500n, "Figma", "Pro plan", true],
      [-12000n, "Stripe Payout", "", false],
    ]);
  });

  it("read a card statement the other way round when its charges are positive", () => {
    const card = [["Date", "Description", "Amount"], ["2025-10-01", "AWS", "42.10"], ["2025-10-03", "AUTOPAY THANK YOU", "-500.00"]];
    const map = guessColumns(card[0]!, card.slice(1), "en-US");
    const rows = readRows(card.slice(1), { map, dateOrder: "YMD", mark: ".", currency: "USD", flip: true });
    expect(rows.map((r) => [r.amount, r.outflow])).toEqual([
      [4210n, true],
      [-50000n, false],
    ]);
  });
});

describe("typed amounts", () => {
  it("read what people type, in either convention", () => {
    expect(parseTypedAmount("49", "en-US", "USD")).toBe(4900n);
    expect(parseTypedAmount("49.5", "en-US", "USD")).toBe(4950n);
    expect(parseTypedAmount("49,50", "en-US", "EUR")).toBe(4950n);
    expect(parseTypedAmount("1 234,56", "fr-FR", "EUR")).toBe(123456n);
    expect(parseTypedAmount("1,234.56", "fr-FR", "USD")).toBe(123456n);
    expect(parseTypedAmount("-12.00", "en-US", "USD")).toBe(-1200n);
    expect(parseTypedAmount("1500", "en-US", "JPY")).toBe(1500n);
  });

  it("let the workspace locale settle 1.234 and 1,234", () => {
    expect(parseTypedAmount("1,234", "en-US", "USD")).toBe(123400n);
    expect(parseTypedAmount("1.234", "fr-FR", "EUR")).toBe(123400n);
    expect(parseTypedAmount("1,234", "fr-FR", "EUR")).toBeNull(); // 1.234 € has a cent too many
    expect(parseTypedAmount("", "en-US", "USD")).toBeNull();
    expect(parseTypedAmount("ten", "en-US", "USD")).toBeNull();
  });
});

describe("import rows", () => {
  const row: ImportRow = { date: day(2025, 10, 2), amount: 699n, vendor: "PRLV OVH SAS", description: "Hosting", occurrence: 1, target: "", category: "Hosting", always: true };

  it("travel as JSON and come back the same", () => {
    expect(parseImportRows(JSON.stringify([toWire(row)]))).toEqual([row]);
  });

  it("refuse the whole batch when one row is off", () => {
    const wire = toWire(row);
    const bad = [
      { ...wire, date: "2025-02-30" },
      { ...wire, amount: "6.99" },
      { ...wire, amount: "0" },
      { ...wire, vendor: " " },
      { ...wire, target: "drop table" },
      { ...wire, occurrence: -1 },
      { ...wire, always: "yes" },
    ];
    for (const b of bad) expect(parseImportRows(JSON.stringify([wire, b]))).toBeNull();
    expect(parseImportRows("[]")).toBeNull();
    expect(parseImportRows("{")).toBeNull();
  });

  it("fingerprint the bank row, not the choices made in the preview", () => {
    const a = fingerprintText(row, "EUR");
    expect(a).toBe("2025-10-02|699|EUR|prlv ovh sas|hosting|1");
    expect(fingerprintText({ ...row, occurrence: 0 }, "EUR")).not.toBe(a);
    expect(fingerprintText({ ...row, vendor: "prlv OVH sas" }, "EUR")).toBe(a);
  });
});

describe("vendor rules", () => {
  const rules = [
    { match: "apple", projectId: "p1", shared: false, category: "Software" },
    { match: "apple developer", projectId: null, shared: true, category: "Developer program" },
    { match: "ovh", projectId: "p2", shared: false, category: "Hosting" },
  ];

  it("pick the longest text the vendor contains, ignoring case and accents", () => {
    expect(matchRule("APPLE DEVELOPER PROGRAM", rules)?.category).toBe("Developer program");
    expect(matchRule("Apple Store Opéra", rules)?.projectId).toBe("p1");
    expect(matchRule("PRLV OVH SAS", rules)?.category).toBe("Hosting");
    expect(matchRule("Figma", rules)).toBeNull();
    expect(ruleMatchFor("  CB   Figma  ")).toBe("cb figma");
    expect(cleanVendor(" a   b ")).toBe("a b");
  });
});

describe("shared allocation", () => {
  const projects = [
    { id: "habit", active: true, net: 30_000n },
    { id: "saas", active: true, net: 10_000n },
    { id: "old", active: false, net: 50_000n },
  ];

  it("splits evenly across active projects, to the cent", () => {
    expect(Object.fromEntries(allocate(1_000n, "even", projects))).toEqual({ habit: 500n, saas: 500n });
    expect(Object.fromEntries(allocate(1_001n, "even", projects))).toEqual({ habit: 501n, saas: 500n });
    expect(Object.fromEntries(allocate(100n, "even", [...projects, { id: "c", active: true, net: 0n }]))).toEqual({ habit: 34n, saas: 33n, c: 33n });
  });

  it("splits by revenue on positive nets, or evenly when nobody earned", () => {
    expect(Object.fromEntries(allocate(9_999n, "by_revenue", projects))).toEqual({ habit: 7_499n, saas: 2_500n });
    const losing = projects.map((p) => ({ ...p, net: -1n }));
    expect(Object.fromEntries(allocate(1_000n, "by_revenue", losing))).toEqual({ habit: 500n, saas: 500n });
  });

  it("follows custom percentages, and Owner pays allocates nothing", () => {
    expect(Object.fromEntries(allocate(10_000n, "custom", projects, { habit: "66.67", saas: "33.33" }))).toEqual({ habit: 6_667n, saas: 3_333n });
    expect(Object.fromEntries(allocate(100n, "custom", projects, { habit: "33.33", saas: "33.33", old: "33.34" }))).toEqual({ habit: 33n, saas: 33n, old: 34n });
    expect(allocate(10_000n, "owner_pays", projects).size).toBe(0);
    expect(allocate(10_000n, "even", projects.map((p) => ({ ...p, active: false }))).size).toBe(0);
    expect(Object.fromEntries(allocate(-1_001n, "even", projects))).toEqual({ habit: -500n, saas: -501n }); // a credit
  });

  it("checks custom percentages add up to 100", () => {
    expect(validCustom({ a: "60", b: "40" })).toBe(true);
    expect(validCustom({ a: "33.33", b: "33.33", c: "33.34" })).toBe(true);
    expect(validCustom({ a: "60", b: "30" })).toBe(false);
    expect(validCustom({ a: "60.001", b: "39.999" })).toBe(false);
    expect(validCustom({ a: "-10", b: "110" })).toBe(false);
    expect(validCustom({})).toBe(false);
  });
});

describe("recurrence", () => {
  const monthly: RecurringSpec = { cadence: "monthly", amortize: false, amount: 1_200n, startDate: day(2025, 1, 31), endDate: null, posted: 0 };

  it("posts monthly on the start day, clamped to month ends without drifting", () => {
    expect([0, 1, 2, 3].map((n) => isoDay(occurrenceDate(monthly, n)))).toEqual(["2025-01-31", "2025-02-28", "2025-03-31", "2025-04-30"]);
    expect(duePostings(monthly, day(2025, 3, 30)).map((p) => isoDay(p.date))).toEqual(["2025-01-31", "2025-02-28"]);
    expect(duePostings({ ...monthly, posted: 2 }, day(2025, 3, 31)).map((p) => p.n)).toEqual([2]);
    expect(isoDay(nextPostingDate({ ...monthly, posted: 3 })!)).toBe("2025-04-30");
  });

  it("posts yearly once a year, and amortized as twelfths with the cents up front", () => {
    const yearly: RecurringSpec = { cadence: "yearly", amortize: false, amount: 9_900n, startDate: day(2025, 6, 15), endDate: null, posted: 0 };
    expect(duePostings(yearly, day(2026, 6, 15)).map((p) => [isoDay(p.date), p.amount])).toEqual([
      ["2025-06-15", 9_900n],
      ["2026-06-15", 9_900n],
    ]);
    const amortized = { ...yearly, amortize: true };
    expect(occurrenceAmount(amortized, 0)).toBe(825n); // $99.00 → $8.25 a month (SPEC.md)
    const odd = { ...amortized, amount: 10_000n };
    const year = Array.from({ length: 12 }, (_, n) => occurrenceAmount(odd, n));
    expect(year.slice(0, 5)).toEqual([834n, 834n, 834n, 834n, 833n]);
    expect(year.reduce((a, b) => a + b, 0n)).toBe(10_000n);
    expect(occurrenceAmount(odd, 12)).toBe(834n); // the next year starts again
    expect(duePostings(amortized, day(2025, 8, 20)).map((p) => isoDay(p.date))).toEqual(["2025-06-15", "2025-07-15", "2025-08-15"]);
  });

  it("stops at the end date", () => {
    const ending = { ...monthly, startDate: day(2025, 1, 10), endDate: day(2025, 3, 9) };
    expect(duePostings(ending, day(2025, 12, 31)).map((p) => isoDay(p.date))).toEqual(["2025-01-10", "2025-02-10"]);
    expect(nextPostingDate({ ...ending, posted: 2 })).toBeNull();
  });
});
