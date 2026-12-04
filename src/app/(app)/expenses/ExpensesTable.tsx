"use client";

import { useActionState, useEffect, useState } from "react";
import { noonUtc, parseIsoDay, type Day } from "@/lib/calendar";
import { copy, proposed } from "@/lib/copy";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import { Button } from "@/ui/Button";
import { withParams } from "@/ui/entries";
import { Select } from "@/ui/Field";
import { Amount, checkboxClass, pageStyles as styles, Table, type Column } from "@/ui/Page";
import { showToast } from "@/ui/ToastHost";
import { assignExpenses, type AssignState } from "./actions";

export type ExpenseView = {
  id: string;
  date: string;
  amount: bigint;
  currency: string;
  category: string | null;
  projectName: string | null;
  shared: boolean;
  partnerName: string | null;
  vendor: string;
};

type Props = {
  expenses: ExpenseView[];
  workspace: { name: string; baseCurrency: string; locale: Locale };
  projects: { id: string; name: string }[];
  columns: Column[];
  href: { path: string; current: Record<string, string | undefined> };
  readOnly: boolean;
};

/** A civil date as the table shows it: "Oct 6", or "Oct 6, 2025" in other years. */
export function expenseDate(iso: string, locale: Locale): string {
  return formatDate(noonUtc(parseIsoDay(iso) as Day), { locale, timeZone: "UTC" });
}

/** Expenses table (transactions pattern). Select rows → put them on a project or Shared. */
export function ExpensesTable({ expenses, workspace, projects, columns, href, readOnly }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [state, action, pending] = useActionState<AssignState, FormData>(assignExpenses, {});

  useEffect(() => {
    if (state.saved) {
      setSelected(new Set());
      showToast(copy.toasts.saved);
    }
  }, [state]);

  const all = expenses.length > 0 && selected.size === expenses.length;
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = expenses.map((e) => ({
    key: e.id,
    href: withParams(href.path, href.current, { expense: e.id }),
    selected: selected.has(e.id),
    lead: readOnly ? <span /> : <input type="checkbox" className={checkboxClass} aria-label={copy.a11y.selectRow} checked={selected.has(e.id)} onChange={() => toggle(e.id)} />,
    cells: [
      <Amount key="a" value={formatMoney(e.amount, e.currency, workspace.locale)} code={e.currency !== workspace.baseCurrency ? e.currency : null} />,
      e.category ?? <span className="empty">{EMPTY}</span>,
      e.projectName ?? (e.shared ? copy.expenses.shared : <span className="empty">{EMPTY}</span>),
      e.partnerName ?? workspace.name,
      e.vendor,
      expenseDate(e.date, workspace.locale),
    ],
  }));

  return (
    <>
      {selected.size > 0 ? (
        <form action={action} className={styles.bulk} aria-label={proposed.selected(selected.size)}>
          <input type="hidden" name="ids" value={[...selected].join(",")} />
          <span className={`t-label ${styles.bulkCount}`}>{proposed.selected(selected.size)}</span>
          <Select name="target" defaultValue="" aria-label={copy.filters.project}>
            <option value="">{copy.expenses.unassigned}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="shared">{copy.expenses.shared}</option>
          </Select>
          <Button type="submit" variant="primary" disabled={pending}>
            {copy.revenue.assign}
          </Button>
        </form>
      ) : null}
      <Table
        columns={columns}
        rows={rows}
        selectable={!readOnly}
        headLead={
          <input
            type="checkbox"
            className={checkboxClass}
            aria-label={copy.a11y.selectAll}
            checked={all}
            disabled={expenses.length === 0}
            onChange={() => setSelected(all ? new Set() : new Set(expenses.map((e) => e.id)))}
          />
        }
      />
    </>
  );
}
