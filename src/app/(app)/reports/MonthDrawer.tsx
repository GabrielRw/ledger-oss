"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import type { MonthKey } from "@/engine";
import { copy, proposed } from "@/lib/copy";
import { EMPTY } from "@/lib/format";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { ConfirmModal } from "@/ui/ConfirmModal";
import { Drawer, Lines, pageStyles as styles } from "@/ui/Page";
import { StepUp } from "@/ui/StepUp";
import { showToast } from "@/ui/ToastHost";
import { closeMonthAction, reopenMonthAction, statementLinkAction, type CloseState, type ReopenState } from "./actions";
import local from "./Reports.module.css";

export type MonthLine = { projectId: string; name: string; net: string; profit: string; over: boolean; failing: boolean };
export type CheckView = { month: MonthKey; label: string; unmapped: number; over: string[]; failing: string[] };

type Props = {
  month: MonthKey;
  title: string;
  status: "open" | "closed";
  lines: MonthLine[];
  /** Open past months: each month a Close would close, with its checks. Null for this month and closed ones. */
  checks: CheckView[] | null;
  /** "Sep 2025 – Sep 2026" when a Close closes earlier months too. */
  span: string;
  partners: { id: string; name: string }[];
  /** REP-4: with the Project chip on, that project's P&L for the month instead of every project's profit. */
  pnl: { project: string; lines: { key: string; value: string }[] } | null;
  exportHref: string;
  /** Back from the re-auth link: the Reopen confirmation opens by itself. */
  confirmReopen: boolean;
  owner: boolean;
  /** The owner has a passkey: the re-auth step can happen here. */
  passkey: boolean;
  closeHref: string;
};

/** A month on Reports (UF-26, UF-28, UF-30): figures per project, the close checks, Close or Reopen, statements. */
export function MonthDrawer({ month, title, status, lines, checks, span, partners, pnl, exportHref, confirmReopen, owner, passkey, closeHref }: Props) {
  const router = useRouter();
  const reopenForm = useRef<HTMLFormElement>(null);
  const [closeState, close, closing] = useActionState<CloseState, FormData>(closeMonthAction, {});
  const [reopenState, reopen, reopening] = useActionState<ReopenState, FormData>(reopenMonthAction, {});
  const [confirm, setConfirm] = useState<"close" | "reopen" | null>(confirmReopen && status === "closed" ? "reopen" : null);

  useEffect(() => {
    if (closeState.closed) {
      setConfirm(null);
      showToast(copy.toasts.closed);
      router.refresh();
    }
  }, [closeState, router]);
  useEffect(() => {
    if (reopenState.reopened) {
      setConfirm(null);
      showToast(copy.toasts.reopened);
      router.replace(`/reports?month=${month}`);
      router.refresh();
    }
  }, [reopenState, router, month]);

  async function copyLink(partnerId: string) {
    const url = await statementLinkAction(partnerId, month);
    if (!url) return;
    await navigator.clipboard.writeText(url).catch(() => {});
    showToast(proposed.copied);
  }

  const blocked = checks?.some((c) => c.unmapped > 0 || c.over.length > 0 || c.failing.length > 0) ?? true;

  return (
    <Drawer
      title={title}
      closeHref={closeHref}
      footer={
        owner ? (
          status === "closed" ? (
            <Button variant="primary" onClick={() => setConfirm("reopen")}>
              {copy.reports.reopen}
            </Button>
          ) : (
            <>
              <Link href={exportHref} className="t-link">
                {copy.reports.export}
              </Link>
              <Button variant="primary" onClick={() => setConfirm("close")} disabled={blocked}>
                {copy.reports.close}
              </Button>
            </>
          )
        ) : null
      }
    >
      <div className={local.status}>
        <Badge variant={status === "closed" ? "success" : "neutral"}>{status === "closed" ? copy.reports.closed : copy.reports.open}</Badge>
      </div>

      {pnl ? (
        <section className={styles.stack} aria-label={pnl.project}>
          <h3 className={local.sectionTitle}>{pnl.project}</h3>
          <Lines items={pnl.lines.length > 0 ? pnl.lines : [{ key: copy.home.profit, value: EMPTY }]} />
        </section>
      ) : (
        <Lines
          items={lines.map((l) => ({
            key: l.name,
            value: (
              <span className={local.lineValue}>
                {l.profit}
                {l.over ? <Badge variant="danger">{copy.split.over}</Badge> : null}
                {l.failing ? <Badge variant="danger">{copy.sources.error}</Badge> : null}
              </span>
            ),
          }))}
        />
      )}

      {checks && checks.length > 0 ? (
        <section className={styles.stack} aria-label={copy.reports.close}>
          {checks
            .filter((c) => c.unmapped > 0 || c.over.length > 0 || c.failing.length > 0)
            .map((c) => (
              <div key={c.month} className={local.check}>
                <span className="t-label">{c.label}</span>
                {c.unmapped > 0 ? (
                  <Link href="/revenue/unmapped" className="t-link">
                    {proposed.unmapped(c.unmapped)}
                  </Link>
                ) : null}
                {c.over.map((p) => (
                  <span key={p} className={local.lineValue}>
                    {p} <Badge variant="danger">{copy.split.over}</Badge>
                  </span>
                ))}
                {c.failing.map((p) => (
                  <span key={p} className={local.lineValue}>
                    {p} <Badge variant="danger">{copy.sources.error}</Badge>
                  </span>
                ))}
              </div>
            ))}
        </section>
      ) : null}

      {partners.length > 0 ? (
        <section className={styles.stack} aria-label={copy.reports.statements}>
          <h3 className={local.sectionTitle}>{copy.reports.statements}</h3>
          <div>
            {partners.map((p) => (
              <div key={p.id} className={local.statement} aria-label={p.name} role="group">
                <span className="t-body">{p.name}</span>
                <span className={local.statementActions}>
                  <a href={`/api/statements/pdf?partner=${p.id}&month=${month}`} className="t-link">
                    {proposed.pdf}
                  </a>
                  {owner ? <Button onClick={() => void copyLink(p.id)}>{copy.sources.copy}</Button> : null}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {confirm === "close" ? (
        <ConfirmModal title={copy.reports.close} onClose={() => setConfirm(null)}>
          <p className="t-body">{span}</p>
          <form action={close} className={styles.drawerFooter}>
            <input type="hidden" name="month" value={month} />
            <Button type="submit" variant="primary" disabled={closing}>
              {copy.reports.close}
            </Button>
          </form>
        </ConfirmModal>
      ) : null}
      {confirm === "reopen" ? (
        <ConfirmModal title={copy.reports.reopen} onClose={() => setConfirm(null)}>
          <p className="t-body">{span}</p>
          <form ref={reopenForm} action={reopen} className={styles.drawerFooter} hidden={Boolean(reopenState.linkSent)}>
            <input type="hidden" name="month" value={month} />
            <Button type="submit" variant="primary" disabled={reopening}>
              {copy.reports.reopen}
            </Button>
          </form>
          {reopenState.linkSent ? <StepUp passkey={passkey} onDone={() => reopenForm.current?.requestSubmit()} /> : null}
        </ConfirmModal>
      ) : null}
    </Drawer>
  );
}
