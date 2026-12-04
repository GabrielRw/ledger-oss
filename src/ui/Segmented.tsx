"use client";

import buttons from "./Button.module.css";
import styles from "./Segmented.module.css";

type Option<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  name: string;
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
};

/** A one-of-n choice drawn as buttons side by side; the chosen one is primary. Radios underneath, for forms and keyboards. */
export function Segmented<T extends string>({ name, label, options, value, onChange, disabled }: Props<T>) {
  return (
    <div className={styles.group} role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <label key={o.value} className={`${buttons.button} ${on ? buttons.primary : buttons.secondary} ${styles.option}`}>
            <input type="radio" name={name} value={o.value} checked={on} disabled={disabled} onChange={() => onChange(o.value)} className={styles.radio} />
            {o.label}
          </label>
        );
      })}
    </div>
  );
}
