"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { copy, proposed } from "@/lib/copy";
import { Button } from "./Button";
import { pageStyles as styles } from "./Page";

/**
 * The re-auth step inside a confirmation (SPEC.md → Security): the link went
 * out by email; with a passkey the owner can do the step here instead, and
 * `onDone` repeats the action, which the fresh session may now take.
 */
export function StepUp({ passkey, onDone }: { passkey: boolean; onDone: () => void }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function withPasskey() {
    setPending(true);
    setFailed(false);
    const { error } = await authClient.signIn.passkey();
    setPending(false);
    if (error) {
      setFailed(true);
      return;
    }
    onDone();
  }

  return (
    <div className={styles.stack}>
      <p className="t-body" role="status">
        {proposed.linkSent}
      </p>
      {passkey ? (
        <div className={styles.drawerFooter}>
          {failed ? (
            <span className="t-meta" role="alert">
              {proposed.passkeyFailed}. {copy.toasts.retry}
            </span>
          ) : null}
          <Button variant="primary" onClick={() => void withPasskey()} disabled={pending}>
            {proposed.passkey}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
