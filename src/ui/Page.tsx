import Link from "next/link";
import type { ReactNode } from "react";
import { EMPTY } from "@/lib/format";
import { Icon } from "./Icon";
import { RowLink } from "./RowLink";
import styles from "./Page.module.css";
import { copy } from "@/lib/copy";

/* Page title: 28/36 700, 16 below, 1 px divider when `divider` is set. */
export function PageHeader({ title, actions, divider }: { title: string; actions?: ReactNode; divider?: boolean }) {
  return (
    <div className={`${styles.header} ${divider ? styles.headerDivider : ""}`}>
      <h1 className="t-page-title">{title}</h1>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}

export function Section({ children }: { children: ReactNode }) {
  return <section className={styles.section}>{children}</section>;
}

/* Tabs (transactions): 14/20 500 secondary, gap 24; active accent text + 2 px underline. */
export type Tab = { key: string; label: string; href: string };

export function Tabs({ tabs, active }: { tabs: Tab[]; active: string }) {
  return (
    <div className={styles.tabs} role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            role="tab"
            aria-selected={isActive}
            className={`${styles.tab} ${isActive ? styles.tabActive : ""}`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}

/* Filter row: chips left, buttons right. */
export function FilterRow({ chips, actions, afterTitle }: { chips: ReactNode; actions?: ReactNode; afterTitle?: boolean }) {
  return (
    <div className={`${styles.filters} ${afterTitle ? styles.filtersAfterTitle : ""}`}>
      <div className={styles.chips}>{chips}</div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </div>
  );
}

/* Filter chip (Home): [⊗] Label │ Value ▾. Value-only chips drop label and divider. */
export function Chip({ label, value, removable }: { label?: string; value: string; removable?: boolean }) {
  return (
    <button type="button" className={styles.chip} aria-haspopup="menu">
      <ChipBody label={label} value={value} removable={removable} />
    </button>
  );
}

export function ChipBody({ label, value, removable }: { label?: string; value: string; removable?: boolean }) {
  return (
    <>
      {removable ? (
        <span className={styles.chipRemove}>
          <Icon name="circleX" size={14} />
        </span>
      ) : null}
      {label ? (
        <>
          <span className={styles.chipLabel}>{label}</span>
          <span className={styles.chipDivider} aria-hidden="true" />
        </>
      ) : null}
      <span className={styles.chipValue}>{value}</span>
      <span className={styles.chipChevron}>
        <Icon name="chevronDown" size={12} />
      </span>
    </>
  );
}

export const chipClass = styles.chip as string;

/* Table (transactions): header 32 tall, rows 36, 1 px subtle dividers, row hover. */
export type Column = { key: string; label: string; align?: "left" | "right" };
export type Row = { key: string; cells: ReactNode[]; href?: string; selected?: boolean; lead?: ReactNode };

type TableProps = {
  columns: Column[];
  rows: Row[];
  /** Checkbox column; `lead` on a row renders in it (an actual checkbox from a client component). */
  selectable?: boolean;
  headLead?: ReactNode;
  /** What an empty table shows: "—" by default, or two words and a button ("No payouts" [Record]). */
  empty?: ReactNode;
  /** A header row above the column labels naming groups of columns, left to right; spans add up to the columns. */
  groups?: { label: string; span: number }[];
};

export function Table({ columns, rows, selectable = true, headLead, empty, groups }: TableProps) {
  const span = columns.length + (selectable ? 1 : 0);
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          {groups ? (
            <tr>
              {selectable ? <th className={styles.thGroup} /> : null}
              {groups.map((g, i) => (
                <th key={i} colSpan={g.span} scope={g.label ? "colgroup" : undefined} className={styles.thGroup}>
                  {g.label}
                </th>
              ))}
            </tr>
          ) : null}
          <tr>
            {selectable ? (
              <th className={`${styles.th} ${styles.checkCell}`} scope="col">
                {headLead ?? <input type="checkbox" className={styles.checkbox} aria-label={copy.a11y.selectAll} disabled={rows.length === 0} />}
              </th>
            ) : null}
            {columns.map((c) => (
              <th key={c.key} scope="col" className={`t-th ${styles.th} ${c.align === "right" ? styles.thRight : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className={styles.emptyRow}>
              <td className={styles.td} colSpan={span}>
                {empty ?? EMPTY}
              </td>
            </tr>
          ) : (
            rows.map((row) => {
              const cells = (
                <>
                  {selectable ? (
                    <td className={`${styles.td} ${styles.checkCell}`}>
                      {row.lead ?? <input type="checkbox" className={styles.checkbox} aria-label={copy.a11y.selectRow} />}
                    </td>
                  ) : null}
                  {row.cells.map((cell, j) => (
                    <td key={j} className={`${styles.td} ${columns[j]?.key === "date" ? styles.cellDate : ""}`}>
                      {cell}
                    </td>
                  ))}
                </>
              );
              return row.href ? (
                <RowLink key={row.key} href={row.href} className={row.selected ? styles.rowSelected : undefined}>
                  {cells}
                </RowLink>
              ) : (
                <tr key={row.key} className={`${styles.row} ${row.selected ? styles.rowSelected : ""}`}>
                  {cells}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export const checkboxClass = styles.checkbox as string;

/* Amount cell: "$4,242.00 USD" — value 600 title, code 400 secondary. */
export function Amount({ value, code }: { value: string; code?: string | null }) {
  return (
    <span className={styles.amount}>
      <span className={styles.amountValue}>{value}</span>
      {code ? <span className={styles.amountCode}>{code}</span> : null}
    </span>
  );
}

/* Overview card group (Home): 3 per row, flat cards on --bg-group. */
export function CardGroup({ children }: { children: ReactNode }) {
  return <div className={styles.cardGroup}>{children}</div>;
}

export function Card({ title, tooltip, value, children }: { title: string; tooltip?: string; value: string; children?: ReactNode }) {
  return (
    <article className={styles.card}>
      <div className={styles.cardHead}>
        <h3 className={`t-card-title ${styles.cardTitle}`}>
          {title}
          {tooltip ? (
            <span className={styles.cardInfo} title={tooltip}>
              <Icon name="info" size={12} />
            </span>
          ) : null}
        </h3>
      </div>
      <p className={`t-card-value ${styles.cardValue} ${value === EMPTY ? "empty" : ""}`}>{value}</p>
      {children}
    </article>
  );
}

/* Drawer (DESIGN.md §6): right side, 480 wide, popover elevation, padding 24; title 20/28 700. */
export function Drawer({ title, closeHref, children, footer }: { title: string; closeHref: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <Link href={closeHref} className={styles.drawerBackdrop} aria-hidden="true" tabIndex={-1} scroll={false} />
      <aside className={styles.drawer} role="dialog" aria-label={title}>
        <div className={styles.drawerHead}>
          <h2 className={styles.drawerTitle}>{title}</h2>
          <Link href={closeHref} className={styles.drawerClose} aria-label={copy.a11y.close} scroll={false}>
            <Icon name="x" size={14} />
          </Link>
        </div>
        {children}
        {footer ? <div className={styles.drawerFooter}>{footer}</div> : null}
      </aside>
    </>
  );
}

/* Key → value lines for drawers. */
export function Lines({ items }: { items: { key: string; value: ReactNode }[] }) {
  return (
    <dl className={styles.lines}>
      {items.map((it) => (
        <div key={it.key} className={styles.line}>
          <dt className={styles.lineKey}>{it.key}</dt>
          <dd className={styles.lineValue}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const pageStyles = styles;
