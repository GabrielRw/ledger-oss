import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("CSV export", () => {
  it("quotes what needs quoting and keeps our decimals as they are", () => {
    const csv = toCsv(["date", "vendor", "amount"], [["2026-09-30", 'Figma, "Inc."', { amount: "-15.00" }], ["2026-10-01", "line\nbreak", null]]);
    expect(csv).toBe('﻿date,vendor,amount\r\n2026-09-30,"Figma, ""Inc.""",-15.00\r\n2026-10-01,"line\nbreak",\r\n');
  });

  it("defuses text that a spreadsheet would run as a formula", () => {
    const csv = toCsv(["note"], [["=HYPERLINK(\"x\")"], ["+1"], ["-2"], ["@sum"], ["plain"]]);
    expect(csv.split("\r\n").slice(1, 6)).toEqual(["\"'=HYPERLINK(\"\"x\"\")\"", "'+1", "'-2", "'@sum", "plain"]);
  });
});
