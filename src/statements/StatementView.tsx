import { noonUtc, parseIsoDay, type Day } from "@/lib/calendar";
import { copy, proposed } from "@/lib/copy";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { Lines, pageStyles } from "@/ui/Page";
import type { StatementData } from "./build";
import { monthTitle } from "./month";
import styles from "./Statement.module.css";

/**
 * The statement as a page (UF-30): read-only, the same lines as the PDF.
 * `embedded`: inside the app (a partner's Reports drawer), without its own page frame and title.
 */
export function StatementView({ data, pdfHref, embedded = false }: { data: StatementData; pdfHref: string; embedded?: boolean }) {
  const locale = data.workspace.locale as Locale;
  const money = (x: bigint) => formatMoney(x, data.workspace.baseCurrency, locale);
  const Frame = embedded ? "div" : "main";
  return (
    <Frame className={embedded ? undefined : styles.page}>
      <div className={embedded ? undefined : styles.column}>
        <div className={styles.head}>
          <div>
            {embedded ? null : <h1 className="t-page-title">{copy.lexicon.statement}</h1>}
            <p className={`t-body ${styles.sub}`}>
              {data.partner.name} · {monthTitle(data.month, locale)} · {data.workspace.name}
            </p>
          </div>
          <a href={pdfHref} className="t-link">
            {proposed.pdf}
          </a>
        </div>
        {data.lines.map((l) => (
          <section key={l.projectId} className={styles.block} aria-label={l.projectName}>
            <h2 className={styles.blockTitle}>{l.projectName}</h2>
            <Lines
              items={[
                { key: copy.home.grossVolume, value: money(l.gross) },
                { key: copy.home.netVolume, value: money(l.net) },
                { key: copy.shell.expenses, value: money(l.expenses) },
                ...(l.contributions !== null ? [{ key: copy.micro.contributions, value: money(l.contributions) }] : []),
                { key: copy.home.profit, value: money(l.profit) },
                { key: copy.lexicon.rule, value: <code className={styles.formula}>{l.rule ?? EMPTY}</code> },
                ...(l.reimbursement !== 0n ? [{ key: copy.losses.reimburseFirst, value: money(l.reimbursement) }] : []),
                { key: data.micro ? copy.micro.invoice : copy.cards.partnerShare, value: <strong>{money(l.share)}</strong> },
              ]}
            />
          </section>
        ))}
        <section className={styles.block} aria-label={copy.home.payouts}>
          <h2 className={styles.blockTitle}>{copy.home.payouts}</h2>
          {data.payouts.length === 0 ? (
            <p className="t-body empty">{copy.payouts.noPayouts}</p>
          ) : (
            <Lines
              items={data.payouts.map((p) => ({
                key: `${formatDate(noonUtc(parseIsoDay(p.paidAt) as Day), { locale, timeZone: "UTC" })}${p.method ? ` · ${p.method}` : ""}`,
                value: money(p.amount),
              }))}
            />
          )}
        </section>
        <div className={pageStyles.line}>
          <span className={pageStyles.lineKey}>{copy.home.owed}</span>
          <strong className={pageStyles.lineValue}>{money(data.owed)}</strong>
        </div>
      </div>
    </Frame>
  );
}
