"use client";

import { useActionState, useEffect } from "react";
import { copy } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { Field, Input } from "@/ui/Field";
import { pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { markDeclaredAction, type DeclareState } from "./actions";

/** UF-41: after declaring on urssaf.fr, the amount paid → Mark declared. Stays mounted once declared (`done`) for the toast. */
export function DeclareForm({ period, paid, done }: { period: string; paid: string; done: boolean }) {
  const [state, action, saving] = useActionState<DeclareState, FormData>(markDeclaredAction, {});
  useEffect(() => {
    if (state.saved) showToast(copy.toasts.saved);
  }, [state]);
  if (done) return null;
  return (
    <form className={styles.stack} onSubmit={submitWith(action)} noValidate aria-label={copy.micro.markDeclared}>
      <input type="hidden" name="period" value={period} />
      <Field label={copy.payouts.paid} htmlFor="declare-paid" error={state.error === "paid" ? copy.payouts.paid : undefined}>
        <Input id="declare-paid" name="paid" inputMode="decimal" defaultValue={paid} invalid={state.error === "paid"} />
      </Field>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={saving}>
          {copy.micro.markDeclared}
        </Button>
      </div>
    </form>
  );
}
