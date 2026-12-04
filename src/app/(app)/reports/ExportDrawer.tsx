"use client";

import { useState } from "react";
import { isoDay, parseIsoDay, type Day } from "@/lib/calendar";
import { copy, lazy, proposed } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { DateInput } from "@/ui/DateInput";
import { Field } from "@/ui/Field";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import local from "./Reports.module.css";

const FILES = lazy(() => ([
  { kind: "entries", label: copy.revenue.transactions },
  { kind: "expenses", label: copy.shell.expenses },
  { kind: "allocations", label: copy.projects.splitTab },
  { kind: "payouts", label: copy.shell.payouts },
  // REP-4: each project's P&L by month.
  { kind: "pnl", label: copy.shell.projects },
] as const));

/** UF-31: Export → a date range → one CSV each for transactions, expenses, the split, payouts and the projects' P&L. */
export function ExportDrawer({ from, to, locale, closeHref }: { from: string; to: string; locale: Locale; closeHref: string }) {
  const [start, setStart] = useState<Day | null>(parseIsoDay(from));
  const [end, setEnd] = useState<Day | null>(parseIsoDay(to));
  const ready = start !== null && end !== null && start <= end;
  return (
    <Drawer title={copy.reports.export} closeHref={closeHref}>
      <div className={local.dates}>
        <Field label={copy.datePicker.start} htmlFor="export-start">
          <DateInput id="export-start" name="from" label={copy.datePicker.start} defaultValue={parseIsoDay(from)} locale={locale} onChange={setStart} />
        </Field>
        <Field label={copy.datePicker.end} htmlFor="export-end">
          <DateInput id="export-end" name="to" label={copy.datePicker.end} defaultValue={parseIsoDay(to)} locale={locale} onChange={setEnd} />
        </Field>
      </div>
      <div className={local.downloads}>
        {FILES.map((f) => (
          <div key={f.kind} className={local.download}>
            <span className="t-body">{f.label}</span>
            {ready ? (
              <a className="t-link" href={`/api/export/${f.kind}?from=${isoDay(start)}&to=${isoDay(end)}`} download aria-label={`${proposed.csv} · ${f.label}`}>
                {proposed.csv}
              </a>
            ) : (
              <span className={`t-body ${styles.caption}`}>{proposed.csv}</span>
            )}
          </div>
        ))}
      </div>
    </Drawer>
  );
}
