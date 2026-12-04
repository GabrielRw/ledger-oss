"use client";

import { useActionState, useEffect, useState } from "react";
import { parseIsoDay } from "@/lib/calendar";
import { copy, names, proposed } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { ACTIVITY_LABELS } from "@/micro/labels";
import { ACTIVITIES, type Activity } from "@/micro/rates";
import { Button } from "@/ui/Button";
import { DateInput } from "@/ui/DateInput";
import { Field, Select } from "@/ui/Field";
import { checkboxClass, pageStyles as styles } from "@/ui/Page";
import { Segmented } from "@/ui/Segmented";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { saveMicroAction, type MicroFormState } from "./actions";

// Read at render, in the language being drawn.
const appStore = () => names.stores.APP_STORE as string;
const acreEnd = () => `${copy.micro.acre} · ${copy.datePicker.end}`;

type Props = {
  initial: {
    on: boolean;
    activity: Activity;
    declareEvery: "month" | "quarter";
    versementLiberatoire: boolean;
    acreUntil: string | null;
    storeAmount: "proceeds" | "price";
    /** PLT-6: the company's choice; micro mode always counts what was received. */
    basis: "earned" | "cash";
  };
  /** Micro mode counts euros: other base currencies can't turn it on. */
  euro: boolean;
  locale: Locale;
};

/** UF-39: Status, then Activity, Declaration, Versement libératoire, ACRE and the App Store amount. A company picks its Basis (PLT-6). */
export function MicroForm({ initial, euro, locale }: Props) {
  const [state, action, saving] = useActionState<MicroFormState, FormData>(saveMicroAction, {});
  const [regime, setRegime] = useState<"company" | "micro_fr">(initial.on ? "micro_fr" : "company");
  const [every, setEvery] = useState(initial.declareEvery);
  const [store, setStore] = useState(initial.storeAmount);
  const [acre, setAcre] = useState(initial.acreUntil !== null);
  const [basis, setBasis] = useState(initial.basis);
  useEffect(() => {
    if (state.saved) showToast(copy.toasts.saved);
  }, [state]);
  const micro = regime === "micro_fr";

  return (
    <form className={styles.stack} onSubmit={submitWith(action)} noValidate aria-label={copy.micro.status}>
      <Field label={copy.micro.status} htmlFor="micro-status" error={state.error === "currency" || (micro && !euro) ? `${proposed.currency} · EUR` : undefined}>
        <Segmented
          name="regime"
          label={copy.micro.status}
          options={[
            { value: "company", label: copy.micro.company },
            { value: "micro_fr", label: copy.micro.microEntreprise },
          ]}
          value={regime}
          onChange={setRegime}
        />
      </Field>
      {micro ? (
        <>
          <Field label={copy.micro.activity} htmlFor="micro-activity">
            <Select id="micro-activity" name="activity" defaultValue={initial.activity}>
              {ACTIVITIES.map((a) => (
                <option key={a} value={a}>
                  {ACTIVITY_LABELS[a]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={copy.lexicon.declaration} htmlFor="micro-every">
            <Segmented
              name="declareEvery"
              label={copy.lexicon.declaration}
              options={[
                { value: "month", label: copy.micro.monthly },
                { value: "quarter", label: copy.micro.quarterly },
              ]}
              value={every}
              onChange={setEvery}
            />
          </Field>
          <Field label={appStore()} htmlFor="micro-store">
            <Segmented
              name="storeAmount"
              label={appStore()}
              options={[
                { value: "proceeds", label: copy.home.netVolume },
                { value: "price", label: copy.home.grossVolume },
              ]}
              value={store}
              onChange={setStore}
            />
          </Field>
          <label className={styles.inline}>
            <input type="checkbox" name="versementLiberatoire" className={checkboxClass} defaultChecked={initial.versementLiberatoire} />
            <span className="t-body">{copy.micro.versementLiberatoire}</span>
          </label>
          <label className={styles.inline}>
            <input type="checkbox" name="acre" className={checkboxClass} checked={acre} onChange={(e) => setAcre(e.currentTarget.checked)} />
            <span className="t-body">{copy.micro.acre}</span>
          </label>
          {acre ? (
            <Field label={acreEnd()} htmlFor="micro-acre-until" error={state.error === "acre" ? acreEnd() : undefined}>
              <DateInput id="micro-acre-until" name="acreUntil" label={acreEnd()} defaultValue={parseIsoDay(initial.acreUntil)} locale={locale} />
            </Field>
          ) : null}
        </>
      ) : (
        <>
          <Field label={copy.split.basis} htmlFor="workspace-basis">
            <Segmented
              name="basis"
              label={copy.split.basis}
              options={[
                { value: "earned", label: proposed.earned },
                { value: "cash", label: copy.micro.received },
              ]}
              value={basis}
              onChange={setBasis}
            />
          </Field>
          {/* Off: keep the choices as they were, so turning it back on finds them. */}
          <input type="hidden" name="activity" value={initial.activity} />
          <input type="hidden" name="declareEvery" value={initial.declareEvery} />
          <input type="hidden" name="storeAmount" value={initial.storeAmount} />
          {initial.versementLiberatoire ? <input type="hidden" name="versementLiberatoire" value="on" /> : null}
          {initial.acreUntil ? (
            <>
              <input type="hidden" name="acre" value="on" />
              <input type="hidden" name="acreUntil" value={initial.acreUntil} />
            </>
          ) : null}
        </>
      )}
      <div className={styles.actions}>
        <Button type="submit" disabled={saving || (micro && !euro)}>
          {copy.split.save}
        </Button>
      </div>
    </form>
  );
}
