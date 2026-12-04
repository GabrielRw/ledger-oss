"use client";

import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { pageStyles as styles } from "./Page";
import { copy } from "@/lib/copy";

/**
 * Confirmation modal (DESIGN.md §6): centred, 480 wide; the title is the
 * action, the body names what it acts on, one primary button repeats the action.
 */
export function ConfirmModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className={styles.modalBackdrop} role="presentation" onClick={onClose}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className={styles.drawerHead}>
          <h2 className={styles.drawerTitle}>{title}</h2>
          <button type="button" className={styles.drawerClose} aria-label={copy.a11y.close} onClick={onClose}>
            <Icon name="x" size={14} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
