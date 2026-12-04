"use client";

import Link from "next/link";
import { useRef, useState, type MouseEvent } from "react";
import { copy } from "@/lib/copy";
import type { CardModel } from "@/lib/home";
import { ButtonLink } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import styles from "../Home.module.css";

/**
 * Overview card (DESIGN.md §6, Home): title ⓘ · value · comparison · chart ·
 * first and last date · Updated / View more. Hover shows a guide and the
 * bucket's value next to the previous period's.
 */
export function OverviewCard({ card, updated }: { card: CardModel; updated: string | null }) {
  const [index, setIndex] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const point = index !== null ? card.points[index] : undefined;

  function onMove(e: MouseEvent<HTMLDivElement>) {
    const box = plot.current?.getBoundingClientRect();
    const n = card.points.length;
    if (!box || box.width === 0 || n === 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
    setIndex(n === 1 ? 0 : Math.round(ratio * (n - 1)));
  }

  const gridlines = card.ticks.length > 0 ? card.ticks : [0, 1 / 3, 2 / 3, 1].map((y) => ({ y, label: "" }));

  return (
    <article className={styles.card} aria-label={card.title}>
      <div className={styles.cardHead}>
        <h3 className={`t-card-title ${styles.cardTitle}`}>{card.title}</h3>
        {card.tooltip ? (
          <span className={styles.cardInfo} title={card.tooltip} role="img" aria-label={card.tooltip}>
            <Icon name="info" size={12} />
          </span>
        ) : null}
        {card.href ? (
          <ButtonLink href={card.href} icon="binoculars" className={styles.explore}>
            {copy.cards.explore}
          </ButtonLink>
        ) : null}
      </div>
      <p className={`t-card-value ${styles.cardValue} ${card.empty ? "empty" : ""}`}>{card.value}</p>
      {card.comparison ? <p className="t-meta">{card.comparison}</p> : null}

      <div className={styles.cardChart}>
        <div className={styles.cardPlot} ref={plot} onMouseMove={onMove} onMouseLeave={() => setIndex(null)} data-testid="card-chart">
          {gridlines.map((t, i) => (
            <span key={i} className={styles.hline} style={{ top: `${t.y * 100}%` }} aria-hidden="true" />
          ))}
          {card.line ? (
            <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {card.previousLine ? <path d={card.previousLine} className={styles.previousLine} vectorEffect="non-scaling-stroke" /> : null}
              <path d={card.line} className={styles.cardLine} vectorEffect="non-scaling-stroke" />
            </svg>
          ) : null}
          {point ? (
            <>
              <span className={styles.guide} style={{ left: `${point.x * 100}%` }} aria-hidden="true" />
              <div className={`${styles.tooltip} ${point.x > 0.6 ? styles.tooltipLeft : ""}`} style={{ left: `${point.x * 100}%` }} role="tooltip">
                <span className="t-small">{point.label}</span>
                <span className={styles.tooltipValue}>{point.value}</span>
                {point.previous ? <span className="t-small">{point.previous}</span> : null}
              </div>
            </>
          ) : null}
        </div>
        <div className={styles.yLabels} aria-hidden="true">
          {card.ticks.map((t) => (
            <span key={t.label} className={`t-axis ${styles.yLabel}`} style={{ top: `${t.y * 100}%` }}>
              {t.label}
            </span>
          ))}
        </div>
      </div>
      <div className={`t-small ${styles.xLabels}`}>
        <span>{card.xLabels[0]}</span>
        <span>{card.xLabels[1]}</span>
      </div>

      <div className={styles.cardFooter}>
        <span className="t-meta">{updated ?? ""}</span>
        {card.href ? (
          <Link href={card.href} className="t-link">
            {copy.cards.viewMore}
          </Link>
        ) : null}
      </div>
    </article>
  );
}
