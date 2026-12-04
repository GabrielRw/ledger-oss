import styles from "./ProjectMark.module.css";

const TINTS: Record<string, string> = {
  accent: styles.accent as string,
  success: styles.success as string,
  warning: styles.warning as string,
  danger: styles.danger as string,
  neutral: styles.neutral as string,
};

/** A project's mark: its initial on a status tint, like the workspace logo (no emoji, DESIGN.md §1). */
export function ProjectMark({ name, icon, size = 20 }: { name: string; icon: string | null; size?: 20 | 28 }) {
  return (
    <span className={`${styles.mark} ${TINTS[icon ?? "accent"] ?? styles.accent} ${size === 28 ? styles.large : ""}`} aria-hidden="true">
      {(name.trim()[0] ?? "·").toUpperCase()}
    </span>
  );
}

export const markTints = TINTS;
export const markStyles = styles;
