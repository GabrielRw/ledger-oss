"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./Shell.module.css";

type Props = {
  /** The element that opens the menu. Receives aria attributes and the click handler. */
  trigger: (props: {
    onClick: () => void;
    "aria-expanded": boolean;
    "aria-haspopup": "menu";
    "aria-controls": string;
  }) => ReactNode;
  align?: "left" | "right";
  children: ReactNode;
  label: string;
};

/** Popover menu anchored 8 px below its trigger. Esc and click-outside close it. */
export function Menu({ trigger, align = "left", children, label }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  return (
    <div className={styles.menuAnchor} ref={ref}>
      {trigger({
        onClick: () => setOpen((o) => !o),
        "aria-expanded": open,
        "aria-haspopup": "menu",
        "aria-controls": id,
      })}
      {open ? (
        <div
          id={id}
          role="menu"
          aria-label={label}
          className={`${styles.menu} ${align === "right" ? styles.menuRight : styles.menuLeft}`}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
