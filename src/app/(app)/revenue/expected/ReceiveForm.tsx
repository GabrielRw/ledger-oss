"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import type { Day } from "@/lib/calendar";
import { copy } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { Button } from "@/ui/Button";
import { DateInput } from "@/ui/DateInput";
import { Field, Input, sentence } from "@/ui/Field";
import { pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { markReceivedAction, type ReceiveState } from "./actions";

type Props = { store: string; period: string; expected: string; on: Day; today: Day; locale: Locale; closeHref: string; done: boolean };

/**
 * UF-40: the bank amount and day Apple's payment arrived. Stays mounted once
 * the payment is received (`done`, nothing shown) so the toast and the way
 * back still happen after the page re-renders.
 */
export function ReceiveForm({ store, period, expected, on, today, locale, closeHref, done }: Props) {
  const router = useRouter();
  const [state, action, saving] = useActionState<ReceiveState, FormData>(markReceivedAction, {});
  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);
  const amount = sentence(copy.revenue.amount);
  const date = sentence(copy.revenue.date);
  if (done) return null;
  return (
    <form className={styles.stack} onSubmit={submitWith(action)} noValidate aria-label={copy.micro.markReceived}>
      <input type="hidden" name="store" value={store} />
      <input type="hidden" name="period" value={period} />
      <Field label={amount} htmlFor="receive-amount" error={state.error === "amount" ? amount : undefined}>
        <Input id="receive-amount" name="amount" inputMode="decimal" defaultValue={expected} invalid={state.error === "amount"} autoFocus />
      </Field>
      <Field label={date} htmlFor="receive-on" error={state.error === "date" || state.error === "closed" ? (state.error === "closed" ? copy.reports.closed : date) : undefined}>
        <DateInput id="receive-on" name="on" label={date} defaultValue={on} max={today} locale={locale} />
      </Field>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={saving}>
          {copy.micro.markReceived}
        </Button>
      </div>
    </form>
  );
}
