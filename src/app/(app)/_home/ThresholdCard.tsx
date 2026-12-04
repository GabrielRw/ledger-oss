import { Icon } from "@/ui/Icon";
import styles from "../Home.module.css";

type Props = { title: string; tooltip: string; value: string; caption: string; ratio: number; level: "ok" | "warn" | "alert" };

/**
 * Threshold meter (DESIGN.md §6, micro mode): an overview card with a meter
 * in place of the chart. The fill turns warning at 80% and danger at 100%.
 */
export function ThresholdCard({ title, tooltip, value, caption, ratio, level }: Props) {
  const fill = Math.max(0, Math.min(1, ratio));
  return (
    <article className={styles.card} aria-label={title}>
      <div className={styles.cardHead}>
        <h3 className={`t-card-title ${styles.cardTitle}`}>{title}</h3>
        <span className={styles.cardInfo} title={tooltip} role="img" aria-label={tooltip}>
          <Icon name="info" size={12} />
        </span>
      </div>
      <p className={styles.meterValue}>{value}</p>
      <p className={styles.meterCaption}>{caption}</p>
      <div className={styles.meter} role="meter" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
        <span className={`${styles.meterFill} ${level === "alert" ? styles.meterAlert : level === "warn" ? styles.meterWarn : ""}`} style={{ width: `${fill * 100}%` }} />
      </div>
    </article>
  );
}
