import { copy } from "@/lib/copy";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { noonUtc, parseIsoDay, type Day } from "@/lib/calendar";
import { A4, PdfDocument } from "@/lib/pdf";
import { monthTitle } from "./month";
import type { StatementData } from "./build";

/** The statement as a one-page (or longer) A4 PDF, in the words of the app. */
export function statementPdf(s: StatementData): Uint8Array {
  const locale = s.workspace.locale as Locale;
  const money = (x: bigint) => formatMoney(x, s.workspace.baseCurrency, locale);
  const doc = new PdfDocument(`${copy.lexicon.statement} · ${s.partner.name} · ${monthTitle(s.month, locale)}`);
  const left = 56;
  const right = A4.width - 56;
  let page = doc.page();
  let y = A4.height - 64;
  const need = (h: number) => {
    if (y - h < 64) {
      page = doc.page();
      y = A4.height - 64;
    }
  };
  const line = (label: string, value: string, o: { bold?: boolean } = {}) => {
    need(20);
    page.text(left, y, label, { size: 10, tone: o.bold ? "text" : "secondary", face: o.bold ? "bold" : "regular" });
    page.text(right, y, value, { size: 10, align: "right", face: o.bold ? "bold" : "regular" });
    y -= 8;
    page.rule(left, y, right);
    y -= 14;
  };

  page.text(left, y, copy.lexicon.statement, { size: 20, face: "bold" });
  page.text(right, y, s.workspace.name, { size: 10, align: "right", tone: "secondary" });
  y -= 24;
  page.text(left, y, `${s.partner.name} · ${monthTitle(s.month, locale)}`, { size: 12 });
  y -= 32;

  for (const l of s.lines) {
    need(160);
    page.text(left, y, l.projectName, { size: 12, face: "bold" });
    y -= 20;
    line(copy.home.grossVolume, money(l.gross));
    line(copy.home.netVolume, money(l.net));
    line(copy.shell.expenses, money(l.expenses));
    if (l.contributions !== null) line(copy.micro.contributions, money(l.contributions));
    line(copy.home.profit, money(l.profit));
    line(copy.lexicon.rule, l.rule ?? EMPTY);
    if (l.reimbursement !== 0n) line(copy.losses.reimburseFirst, money(l.reimbursement));
    line(s.micro ? copy.micro.invoice : copy.cards.partnerShare, money(l.share), { bold: true });
    y -= 12;
  }

  need(60);
  page.text(left, y, copy.home.payouts, { size: 12, face: "bold" });
  y -= 20;
  if (s.payouts.length === 0) line(copy.payouts.noPayouts, EMPTY);
  for (const p of s.payouts) {
    const day = parseIsoDay(p.paidAt) as Day;
    line(`${formatDate(noonUtc(day), { locale, timeZone: "UTC" })}${p.method ? ` · ${p.method}` : ""}`, money(p.amount));
  }
  y -= 12;
  line(copy.home.owed, money(s.owed), { bold: true });
  return doc.bytes();
}
