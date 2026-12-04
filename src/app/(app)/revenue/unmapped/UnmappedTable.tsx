"use client";

import { useActionState, useEffect, useState } from "react";
import type { Project, Workspace } from "@/db/schema";
import { copy, proposed } from "@/lib/copy";
import type { EntryRow } from "@/lib/queries";
import { Button } from "@/ui/Button";
import { entryRows, withParams } from "@/ui/entries";
import { Select } from "@/ui/Field";
import { checkboxClass, pageStyles as styles, Table, type Column } from "@/ui/Page";
import { Toast } from "@/ui/Toast";
import { assignEntries, type AssignState } from "../actions";

type Props = {
  entries: EntryRow[];
  workspace: Workspace;
  projects: Project[];
  columns: Column[];
  /** The page path and its current filters, to build each row's drawer link. */
  href: { path: string; current: Record<string, string | undefined> };
  /** Accountants read: no Assign. */
  readOnly: boolean;
};

/** UF-11: select rows → Assign → optional Always rule. The bulk bar replaces the filter row while rows are selected. */
export function UnmappedTable({ entries, workspace, projects, columns, href, readOnly }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [state, action, pending] = useActionState<AssignState, FormData>(assignEntries, {});
  const [toasts, setToasts] = useState(0);

  useEffect(() => {
    if (state.saved) {
      setSelected(new Set());
      setToasts((n) => n + 1);
    }
  }, [state]);

  const all = entries.length > 0 && selected.size === entries.length;
  const toggleAll = () => setSelected(all ? new Set() : new Set(entries.map((e) => e.id)));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = entryRows(entries, workspace, (e) => withParams(href.path, href.current, { entry: e.id })).map((row) => ({
    ...row,
    selected: selected.has(row.key),
    lead: <input type="checkbox" className={checkboxClass} aria-label={copy.a11y.selectRow} checked={selected.has(row.key)} onChange={() => toggle(row.key)} />,
  }));

  return (
    <>
      {selected.size > 0 && !readOnly ? (
        <form action={action} className={styles.bulk} aria-label={proposed.selected(selected.size)}>
          <input type="hidden" name="ids" value={[...selected].join(",")} />
          <span className={`t-label ${styles.bulkCount}`}>{proposed.selected(selected.size)}</span>
          <Select name="projectId" defaultValue="" aria-label={copy.filters.project} required>
            <option value="" disabled>
              {copy.filters.project}
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <label className={styles.inline}>
            <input type="checkbox" name="always" className={checkboxClass} />
            <span className="t-body">{copy.revenue.always}</span>
          </label>
          <Button type="submit" variant="primary" disabled={pending}>
            {copy.revenue.assign}
          </Button>
        </form>
      ) : null}
      <Table
        columns={columns}
        rows={rows}
        headLead={<input type="checkbox" className={checkboxClass} aria-label={copy.a11y.selectAll} checked={all} disabled={entries.length === 0} onChange={toggleAll} />}
      />
      <Toast text={copy.toasts.saved} nonce={toasts} />
    </>
  );
}
