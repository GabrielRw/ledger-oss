import type { Workspace } from "@/db/schema";
import { toCsv } from "@/exports/csv";
import { isoDay, noonUtc } from "@/lib/calendar";
import { copy } from "@/lib/copy";
import { EMPTY, formatDate, formatMoney, minorToDecimal, type Locale } from "@/lib/format";
import { A4, PdfDocument } from "@/lib/pdf";
import type { Receipt } from "./revenue-log";

/** The revenue log as files (UF-43): CSV for spreadsheets, PDF to keep. */

export function revenueLogCsv(workspace: Workspace, receipts: readonly Receipt[]): string {
  const currency = workspace.baseCurrency;
  return toCsv(
    ["date_received", "payer", "amount", "currency", "method", "reference", "project"],
    receipts.map((r) => [isoDay(r.on), r.payer, { amount: minorToDecimal(r.amount, currency) }, currency, r.method, r.reference, r.project]),
  );
}

export function revenueLogPdf(workspace: Workspace, year: number, receipts: readonly Receipt[]): Uint8Array {
  const locale = workspace.locale as Locale;
  const money = (x: bigint) => formatMoney(x, workspace.baseCurrency, locale);
  const doc = new PdfDocument(`${copy.micro.revenueLog} · ${workspace.name} · ${year}`);
  const left = 56;
  const right = A4.width - 56;
  const cols = { date: left, payer: left + 72, method: left + 300, amount: right };
  let page = doc.page();
  let y = A4.height - 64;
  const head = () => {
    page.text(cols.date, y, copy.revenue.date, { size: 8, face: "bold", tone: "secondary" });
    page.text(cols.payer, y, copy.revenue.description, { size: 8, face: "bold", tone: "secondary" });
    page.text(cols.method, y, copy.revenue.source, { size: 8, face: "bold", tone: "secondary" });
    page.text(cols.amount, y, copy.revenue.amount, { size: 8, face: "bold", tone: "secondary", align: "right" });
    y -= 8;
    page.rule(left, y, right);
    y -= 14;
  };

  page.text(left, y, copy.micro.revenueLog, { size: 20, face: "bold" });
  page.text(right, y, workspace.name, { size: 10, align: "right", tone: "secondary" });
  y -= 24;
  page.text(left, y, String(year), { size: 12 });
  y -= 32;
  head();
  let total = 0n;
  for (const r of receipts) {
    if (y < 80) {
      page = doc.page();
      y = A4.height - 64;
      head();
    }
    total += r.amount;
    page.text(cols.date, y, formatDate(noonUtc(r.on), { locale, timeZone: "UTC", now: new Date(Date.UTC(year, 6, 1)) }), { size: 9 });
    page.text(cols.payer, y, clip(r.payer ?? EMPTY, 44), { size: 9 });
    page.text(cols.method, y, clip(r.method, 22), { size: 9, tone: "secondary" });
    page.text(cols.amount, y, money(r.amount), { size: 9, align: "right" });
    page.text(cols.payer, y - 11, clip(r.reference, 60), { size: 7, tone: "secondary" });
    y -= 18;
    page.rule(left, y, right);
    y -= 14;
  }
  if (y < 80) {
    page = doc.page();
    y = A4.height - 64;
  }
  page.text(left, y, copy.micro.received, { size: 10, face: "bold" });
  page.text(right, y, money(total), { size: 10, face: "bold", align: "right" });
  return doc.bytes();
}

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
