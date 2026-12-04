import type { ReactNode } from "react";
import styles from "./Centered.module.css";

/** Sign-in and onboarding: one centred 480 px column, title, one primary button. */
export function Centered({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.page}>
      <div className={styles.column}>
        <h1 className={`t-page-title ${styles.title}`}>{title}</h1>
        {children}
      </div>
    </main>
  );
}

export const centeredStyles = styles;
