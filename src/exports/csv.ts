/**
 * CSV for accountants (UF-31): RFC 4180 quoting, CRLF, a BOM so spreadsheet
 * apps read UTF-8, and text cells that could run as formulas defused with a
 * leading apostrophe. Amounts are written as decimals, never as floats.
 */

export type Cell = string | number | bigint | null | undefined | { amount: string };

const RISKY = /^[=+\-@\t\r]/;

function cell(v: Cell): string {
  if (v === null || v === undefined) return "";
  let s: string;
  if (typeof v === "object") s = v.amount; // a decimal we wrote ourselves: left as is
  else if (typeof v === "bigint" || typeof v === "number") s = String(v);
  else s = RISKY.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
