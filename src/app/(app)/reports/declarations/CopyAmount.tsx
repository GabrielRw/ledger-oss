"use client";

import { useState } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { Toast } from "@/ui/Toast";

/** Copy, for pasting an amount into urssaf.fr. */
export function CopyAmount({ value, label }: { value: string; label: string }) {
  const [nonce, setNonce] = useState(0);
  async function copyValue() {
    try {
      await navigator.clipboard.writeText(value);
      setNonce((n) => n + 1);
    } catch {
      // Clipboard blocked (insecure context); the amount is still on screen.
    }
  }
  return (
    <>
      <Button onClick={copyValue} aria-label={`${copy.sources.copy} · ${label}`}>
        {copy.sources.copy}
      </Button>
      <Toast text={proposed.copied} nonce={nonce} />
    </>
  );
}
