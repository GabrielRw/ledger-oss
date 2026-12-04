import { Icon } from "./Icon";
import styles from "./Page.module.css";

export type BadgeVariant = "success" | "neutral" | "warning" | "danger";

const CLASS: Record<BadgeVariant, string> = {
  success: styles.badgeSuccess as string,
  neutral: styles.badgeNeutral as string,
  warning: styles.badgeWarning as string,
  danger: styles.badgeDanger as string,
};

/** DESIGN.md §6 Status badge: height 20, radius 4, 12/16 500; Success carries a ✓. */
export function Badge({ variant, children }: { variant: BadgeVariant; children: string }) {
  return (
    <span className={`${styles.badge} ${CLASS[variant]}`}>
      {children}
      {variant === "success" ? <Icon name="check" size={12} /> : null}
    </span>
  );
}
