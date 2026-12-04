"use client";

import { useEffect, useState } from "react";
import styles from "./Toast.module.css";

/** Shows `text` for 4 s each time `nonce` changes. */
export function Toast({ text, nonce }: { text: string; nonce: number }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (nonce === 0) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(t);
  }, [nonce]);

  if (!visible) return null;
  return (
    <div className={styles.toast} role="status" aria-live="polite">
      {text}
    </div>
  );
}
