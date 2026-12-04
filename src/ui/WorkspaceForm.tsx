"use client";

import { useActionState, useEffect, useState } from "react";
import { copy, proposed } from "@/lib/copy";
import type { WorkspaceFormState } from "@/lib/workspace-input";
import { Button } from "@/ui/Button";
import { centeredStyles as styles } from "@/ui/Centered";
import { Field, Input, Select } from "@/ui/Field";
import { Toast } from "@/ui/Toast";

type Props = {
  action: (prev: WorkspaceFormState, form: FormData) => Promise<WorkspaceFormState>;
  currencies: readonly string[];
  timezones: readonly string[];
  initial?: { name: string; currency: string; timezone: string };
  /** Settings: fields that can't change any more (PLT-6: money in the currency, a closed month). */
  locked?: { currency: boolean; timezone: boolean };
  submitLabel: string;
};

/** UF-01 workspace step and Settings → Workspace share this form. */
export function WorkspaceForm({ action, currencies, timezones, initial, locked, submitLabel }: Props) {
  const [state, formAction, pending] = useActionState(action, {});
  const [timezone, setTimezone] = useState(initial?.timezone ?? "UTC");
  const [savedCount, setSavedCount] = useState(0);

  // Default the timezone to the browser's after mount (never during SSR).
  useEffect(() => {
    if (initial) return;
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timezones.includes(local)) setTimezone(local);
  }, [initial, timezones]);

  useEffect(() => {
    if (state.saved) setSavedCount((n) => n + 1);
  }, [state]);

  const invalid = state.invalid ?? {};

  return (
    <form className={styles.form} action={formAction} noValidate>
      <Field label={proposed.name} htmlFor="name">
        <Input
          id="name"
          name="name"
          type="text"
          maxLength={80}
          required
          autoFocus={!initial}
          defaultValue={initial?.name ?? ""}
          invalid={Boolean(invalid.name)}
        />
      </Field>
      <Field label={proposed.currency} htmlFor="currency">
        <Select id="currency" name="currency" defaultValue={initial?.currency ?? "EUR"} invalid={Boolean(invalid.currency)} disabled={locked?.currency}>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={proposed.timezone} htmlFor="timezone">
        <Select
          id="timezone"
          name="timezone"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          invalid={Boolean(invalid.timezone)}
          disabled={locked?.timezone}
        >
          {timezones.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </Select>
      </Field>
      <div className={styles.actions}>
        <Button type="submit" variant="primary" disabled={pending}>
          {submitLabel}
        </Button>
      </div>
      <Toast text={copy.toasts.saved} nonce={savedCount} />
    </form>
  );
}
