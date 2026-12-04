"use client";

import { useRouter } from "next/navigation";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import styles from "./Page.module.css";

/** A table row that opens `href` on click or Enter, leaving inner controls alone. */
export function RowLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  function go(e: MouseEvent | KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (target.closest("a, button, input, select, label")) return;
    router.push(href);
  }
  return (
    <tr
      className={[styles.row, styles.rowLink, className].filter(Boolean).join(" ")}
      tabIndex={0}
      onClick={go}
      onKeyDown={(e) => {
        if (e.key === "Enter") go(e);
      }}
    >
      {children}
    </tr>
  );
}
