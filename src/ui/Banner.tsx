import Link from "next/link";
import styles from "./Banner.module.css";

export type BannerTone = "warning" | "danger" | "neutral";

/**
 * A notice above the page (*inferred* from the Status badge colors, DESIGN.md
 * §6): one line of deck words and one link. Micro mode uses it for the
 * revenue cap and VAT threshold (UF-42) and January's rate check (UF-44);
 * notices (UF-37) for a sync that stopped and a month ready to close. Those
 * are there when the page loads, so they're a note, not a live status.
 */
export function Banner({ tone, text, href, action, role = "status" }: { tone: BannerTone; text: string; href: string; action: string; role?: "status" | "note" }) {
  return (
    <div className={`${styles.banner} ${styles[tone]}`} role={role}>
      <span className={styles.text}>{text}</span>
      <Link href={href} className={styles.link}>
        {action}
      </Link>
    </div>
  );
}
