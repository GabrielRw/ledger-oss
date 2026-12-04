"use client";

import { useActionState } from "react";
import { proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { centeredStyles as styles } from "@/ui/Centered";
import { acceptInviteAction, type AcceptState } from "./actions";

/** Signed in with the invited address: one button to join. */
export function AcceptForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState<AcceptState, FormData>(acceptInviteAction, {});
  return (
    <form className={styles.form} action={action}>
      <input type="hidden" name="token" value={token} />
      <p className="t-meta">{email}</p>
      {state.error ? (
        <p className={styles.error} role="alert">
          {proposed.linkExpired}.
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={pending}>
          {proposed.continue}
        </Button>
      </div>
    </form>
  );
}
