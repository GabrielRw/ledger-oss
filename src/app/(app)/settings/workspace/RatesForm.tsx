"use client";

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
import { confirmRatesAction, type RatesState } from "./actions";
import local from "./Rates.module.css";

export type RateLine = { key: string; label: string; value: string; unit: "%" | "€"; validFrom: string };

type Props = {
  lines: RateLine[];
  /** January 1 of this year: what Confirm makes the rates valid from unless changed. */
  defaultFrom: Day;
  /** This year's rates aren't confirmed yet: Confirm is the call to action (UF-44). */
  due: boolean;
  locale: Locale;
};

/** Rates (DESIGN.md §7 Micro settings): RATE · VALID FROM, each editable, one Confirm. */
export function RatesForm({ lines, defaultFrom, due, locale }: Props) {
  const [state, action, saving] = useActionState<RatesState, FormData>(confirmRatesAction, {});
  useEffect(() => {
    if (state.saved) showToast(copy.toasts.saved);
  }, [state]);
  const validFrom = sentence(copy.micro.validFrom);

  return (
    <form id="rates" className={styles.stack} onSubmit={submitWith(action)} noValidate aria-label={copy.micro.rates}>
      <h2 className={local.title}>{copy.micro.rates}</h2>
      <table className={local.table}>
        <thead>
          <tr>
            <th scope="col" className={`t-th ${local.th}`}>
              {copy.micro.rate}
            </th>
            <th scope="col" className={`t-th ${local.th} ${local.value}`} />
            <th scope="col" className={`t-th ${local.th}`}>
              {copy.micro.validFrom}
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.key} className={local.row}>
              <td className={`t-body ${local.td}`}>
                <label htmlFor={`rate-${l.key}`}>{l.label}</label>
              </td>
              <td className={`${local.td} ${local.value}`}>
                <span className={local.input}>
                  <Input id={`rate-${l.key}`} name={`rate:${l.key}`} defaultValue={l.value} inputMode="decimal" invalid={state.error === l.key} />
                  <span className={local.unit}>{l.unit}</span>
                </span>
              </td>
              <td className={`t-body ${local.td} ${local.date}`}>{l.validFrom}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Field label={validFrom} htmlFor="rates-valid-from" error={state.error === "validFrom" ? validFrom : undefined}>
        <DateInput id="rates-valid-from" name="validFrom" label={validFrom} defaultValue={defaultFrom} locale={locale} />
      </Field>
      <div className={styles.actions}>
        <Button type="submit" variant={due ? "primary" : "secondary"} disabled={saving}>
          {copy.micro.confirm}
        </Button>
      </div>
    </form>
  );
}
