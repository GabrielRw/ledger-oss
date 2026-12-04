"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { copy, lazy } from "@/lib/copy";
import type { CompareMode } from "@/lib/ranges";
import { Icon } from "@/ui/Icon";
import { pageStyles } from "@/ui/Page";
import { Menu } from "@/ui/shell/Menu";
import shell from "@/ui/shell/Shell.module.css";
import styles from "../Home.module.css";

const LABELS: Record<CompareMode, string> = lazy(() => ({ period: copy.filters.previousPeriod, year: copy.filters.previousYear }));

/**
 * `⊗ Compare │ Previous period ▾` (DESIGN.md §6 Filter chip). ⊗ turns the
 * comparison off; the chip then reads `+ Compare` and its menu turns it back on.
 */
export function CompareChip({ mode, hrefs }: { mode: CompareMode | null; hrefs: Record<CompareMode | "off", string> }) {
  const router = useRouter();
  const menu = (
    <>
      {(Object.keys(LABELS) as CompareMode[]).map((m) => (
        <Link key={m} href={hrefs[m]} role="menuitem" scroll={false} className={`${shell.menuItem} ${m === mode ? shell.menuItemActive : ""}`}>
          {LABELS[m]}
        </Link>
      ))}
    </>
  );

  if (!mode) {
    return (
      <Menu
        label={copy.filters.compare}
        trigger={(props) => (
          <button type="button" className={pageStyles.chip} {...props}>
            <span className={pageStyles.chipRemove}>
              <Icon name="plus" size={12} />
            </span>
            <span className={pageStyles.chipLabel}>{copy.filters.compare}</span>
          </button>
        )}
      >
        {menu}
      </Menu>
    );
  }

  return (
    <span className={`${pageStyles.chip} ${styles.chipGroup}`}>
      <button
        type="button"
        className={`${pageStyles.chipRemove} ${styles.chipToggle}`}
        aria-pressed="true"
        aria-label={copy.filters.compare}
        title={copy.filters.compare}
        onClick={() => router.push(hrefs.off, { scroll: false })}
      >
        <Icon name="circleX" size={14} />
      </button>
      <Menu
        label={copy.filters.compare}
        trigger={(props) => (
          <button type="button" className={styles.chipTrigger} {...props}>
            <span className={pageStyles.chipLabel}>{copy.filters.compare}</span>
            <span className={pageStyles.chipDivider} aria-hidden="true" />
            <span className={pageStyles.chipValue}>{LABELS[mode]}</span>
            <span className={pageStyles.chipChevron}>
              <Icon name="chevronDown" size={12} />
            </span>
          </button>
        )}
      >
        {menu}
      </Menu>
    </span>
  );
}
