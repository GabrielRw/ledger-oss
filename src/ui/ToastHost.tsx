"use client";

import { useEffect, useState } from "react";
import styles from "./Toast.module.css";

const EVENT = "ledger:toast";

/** Shows a toast that outlives the view that asked for it (a drawer that closes on Save). */
export function showToast(text: string): void {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: text }));
}

/** One per app shell, bottom-left, 4 s (DESIGN.md §6). */
export function ToastHost() {
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);

  useEffect(() => {
    const on = (e: Event) => setToast((t) => ({ text: (e as CustomEvent<string>).detail, n: (t?.n ?? 0) + 1 }));
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!toast) return null;
  return (
    <div key={toast.n} className={styles.toast} role="status" aria-live="polite">
      {toast.text}
    </div>
  );
}
