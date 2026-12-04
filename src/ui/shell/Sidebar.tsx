"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import styles from "./Shell.module.css";

export type SidebarItem = {
  href: string;
  label: string;
  /** Right-aligned count, shown only when above 0 (e.g. Unmapped 3). */
  count?: number;
  nested?: boolean;
  /** Match sub-paths too (default: exact). */
  prefix?: boolean;
};

type Props = { title: string; items: SidebarItem[] };

/** Sidebar 200: title 16/24 700, items 28 tall, active = accent text + 2 px bar. */
export function Sidebar({ title, items }: Props) {
  const pathname = usePathname();
  return (
    <aside className={styles.sidebar} aria-label={title}>
      <h2 className={`t-sidebar-title ${styles.sidebarTitle}`}>{title}</h2>
      <ul className={styles.sidebarList}>
        {items.map((item) => {
          const active = item.prefix ? pathname.startsWith(item.href) : pathname === item.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={[
                  styles.sidebarItem,
                  item.nested ? styles.sidebarItemNested : "",
                  active ? styles.sidebarItemActive : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span>{item.label}</span>
                {item.count ? <span className={styles.sidebarCount}>{item.count}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

/** Sidebar + main, for Revenue, Expenses and Settings. */
export function WithSidebar({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.body}>
      {sidebar}
      <main className={styles.main}>{children}</main>
    </div>
  );
}

/** Main only, centred, for Home, Projects, Payouts, Reports. */
export function Full({ children }: { children: ReactNode }) {
  return (
    <div className={styles.body}>
      <main className={`${styles.main} ${styles.mainCentered}`}>{children}</main>
    </div>
  );
}
