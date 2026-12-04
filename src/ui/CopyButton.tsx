"use client";

import { useState } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "./Button";
import { pageStyles as styles } from "./Page";
import { Toast } from "./Toast";

/** A value the owner pastes elsewhere (webhook URL, header): mono text + Copy. */
export function CopyRow({ value, label }: { value: string; label: string }) {
  const [nonce, setNonce] = useState(0);
  async function copyValue() {
    try {
      await navigator.clipboard.writeText(value);
      setNonce((n) => n + 1);
    } catch {
      // Clipboard blocked (insecure context); the value is still selectable.
    }
  }
  return (
    <div className={styles.copyRow}>
      <code className={styles.copyValue} title={value} aria-label={label}>
        {value}
      </code>
      <Button onClick={copyValue}>{copy.sources.copy}</Button>
      <Toast text={proposed.copied} nonce={nonce} />
    </div>
  );
}
