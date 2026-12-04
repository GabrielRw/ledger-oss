import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { Icon } from "./Icon";
import styles from "./Field.module.css";

type FieldProps = {
  label: string;
  htmlFor: string;
  error?: string | undefined;
  children: ReactNode;
};

/** Label 14/20 500 above a 28 px control. Errors: 12/16 danger under the field. */
export function Field({ label, htmlFor, error, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

export function Input({ invalid, className, ...rest }: InputProps) {
  return (
    <div className={styles.control}>
      <input className={[styles.input, invalid ? styles.invalid : "", className].filter(Boolean).join(" ")} {...rest} />
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean };

export function Select({ invalid, className, children, ...rest }: SelectProps) {
  return (
    <div className={styles.control}>
      <select className={[styles.select, invalid ? styles.invalid : "", className].filter(Boolean).join(" ")} {...rest}>
        {children}
      </select>
      <span className={styles.chevron}>
        <Icon name="chevronDown" size={12} />
      </span>
    </div>
  );
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={[styles.textarea, className].filter(Boolean).join(" ")} {...rest} />;
}

/** "AMOUNT" → "Amount": the deck's header words in sentence case, as its casing rule allows. */
export function sentence(header: string): string {
  return header.charAt(0) + header.slice(1).toLowerCase();
}
