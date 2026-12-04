"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { copy, lazy } from "@/lib/copy";
import styles from "./Shell.module.css";

export const NAV_ITEMS = lazy(() => ([
  { href: "/", label: copy.shell.home, section: null },
  { href: "/revenue", label: copy.shell.revenue, section: "revenue" },
  { href: "/expenses", label: copy.shell.expenses, section: "expenses" },
  { href: "/projects", label: copy.shell.projects, section: "projects" },
  { href: "/payouts", label: copy.shell.payouts, section: "payouts" },
  { href: "/reports", label: copy.shell.reports, section: "reports" },
] as const));

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Nav pills: 14/20 600, height 28, padding 0 12. Active: accent fill, white text. Only the sections this person has. */
export function Nav({ sections }: { sections: readonly string[] }) {
  const pathname = usePathname();
  return (
    <nav className={styles.nav} aria-label={copy.a11y.primary}>
      {NAV_ITEMS.filter((item) => item.section === null || sections.includes(item.section)).map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`${styles.pill} ${active ? styles.pillActive : ""}`}
            aria-current={active ? "page" : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
