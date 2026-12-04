"use client";

import { useRef, useState, type MouseEvent } from "react";
import { linePath } from "@/lib/chart";
import { copy, lazy } from "@/lib/copy";
import { EMPTY, formatMoney, formatTime, type Locale } from "@/lib/format";
import type { TodayComparison, TodayData, TodayLine } from "@/lib/home";
import { Icon } from "@/ui/Icon";
import { Menu } from "@/ui/shell/Menu";
import shell from "@/ui/shell/Shell.module.css";
import styles from "../Home.module.css";

type MetricKey = keyof TodayData["metrics"];

const METRIC_LABELS: Record<MetricKey, string> = lazy(() => ({
  gross: copy.home.grossVolume,
  net: copy.home.netVolume,
  profit: copy.home.profit,
}));

const COMPARISON_LABELS: Record<TodayComparison, string> = lazy(() => ({
  yesterday: copy.home.yesterday,
  week: copy.home.sameDayLastWeek,
}));

type Props = { data: TodayData; locale: Locale; currency: string; timeZone: string };

/** Today (Home): metric vs a comparison day, intraday chart up to now. Hover reads any hour. */
export function TodayBlock({ data, locale, currency, timeZone }: Props) {
  const [metric, setMetric] = useState<MetricKey>("gross");
  const [against, setAgainst] = useState<TodayComparison>("yesterday");
  const [hour, setHour] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);

  const m = data.metrics[metric];
  const today = m.today;
  const other = m[against];
  const money = (v: string | bigint) => formatMoney(typeof v === "bigint" ? v : BigInt(v), currency, locale);
  const time = (minute: number) => formatTime(new Date(data.dayStart + minute * 60_000), { locale, timeZone });

  // One scale for both lines, with zero inside it.
  const all = [...today.values, ...other.values].map((v) => BigInt(v));
  const lo = all.reduce((a, b) => (b < a ? b : a), 0n);
  const hi = all.reduce((a, b) => (b > a ? b : a), 0n);
  const span = hi === lo ? 1 : Number(hi - lo);
  const y = (v: string) => (hi === lo ? 1 : 1 - Number(BigInt(v) - lo) / span);
  const x = (minute: number) => Math.min(1, minute / data.dayMinutes);
  const path = (line: TodayLine) => linePath(line.minutes.map((minute, i) => ({ x: x(minute), y: y(line.values[i] ?? "0") })));

  const lastIndex = today.minutes.length - 1;
  const now = { x: x(today.minutes[lastIndex] ?? 0), y: y(today.values[lastIndex] ?? "0") };

  // Hovering an hour shows both values at that hour; otherwise today so far and the other day by now.
  const hovered = hour !== null ? hour * 60 : null;
  const pointAt = (line: TodayLine, minute: number) => {
    const i = line.minutes.indexOf(minute);
    return i >= 0 ? (line.values[i] ?? null) : null;
  };
  const shownToday = hovered === null ? m.atNow.today : pointAt(today, hovered);
  const shownOther = hovered === null ? m.atNow[against] : pointAt(other, hovered);
  const stamp = hovered === null ? time(data.nowMinute) : time(hovered);

  function onMove(e: MouseEvent<HTMLDivElement>) {
    const box = plot.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
    setHour(Math.round((ratio * data.dayMinutes) / 60));
  }

  const hours = Math.round(data.dayMinutes / 60);

  return (
    <div className={styles.todayMain}>
      <div className={styles.metrics}>
        <div className={styles.metric} role="group" aria-label={METRIC_LABELS[metric]}>
          <Selector label={METRIC_LABELS[metric]} options={METRIC_LABELS} onPick={(k) => setMetric(k as MetricKey)} />
          <p className={`t-hero ${styles.metricValue} ${data.empty ? "empty" : ""}`}>{data.empty || shownToday === null ? EMPTY : money(shownToday)}</p>
          <p className="t-timestamp">{stamp}</p>
        </div>
        <div className={styles.metric} role="group" aria-label={COMPARISON_LABELS[against]}>
          <Selector label={COMPARISON_LABELS[against]} options={COMPARISON_LABELS} onPick={(k) => setAgainst(k as TodayComparison)} secondary />
          <p className={`t-hero ${styles.metricValue} ${styles.metricValueSecondary}`}>{data.empty || shownOther === null ? EMPTY : money(shownOther)}</p>
        </div>
      </div>

      <div className={styles.chart}>
        <div className={styles.chartNote}>{data.syncing ? <span className="t-small">{copy.home.syncing}</span> : null}</div>
        <div className={styles.plot} ref={plot} onMouseMove={onMove} onMouseLeave={() => setHour(null)} data-testid="today-chart">
          <div className={styles.gridlines} aria-hidden="true">
            {Array.from({ length: hours + 1 }, (_, h) => (
              <span key={h} className={styles.gridline} />
            ))}
          </div>
          {data.empty ? null : (
            <>
              <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={path(other)} className={styles.compareLine} vectorEffect="non-scaling-stroke" />
                <path d={path(today)} className={styles.todayLine} vectorEffect="non-scaling-stroke" />
              </svg>
              <span className={styles.nowDot} style={{ left: `${now.x * 100}%`, top: `${now.y * 100}%` }} aria-hidden="true" />
            </>
          )}
          {hovered !== null ? <span className={styles.guide} style={{ left: `${x(hovered) * 100}%` }} aria-hidden="true" /> : null}
        </div>
        <div className={`t-small ${styles.axis}`}>
          <span>{time(0)}</span>
          <span>{time(data.dayMinutes - 1)}</span>
        </div>
      </div>
    </div>
  );
}

function Selector({ label, options, onPick, secondary }: { label: string; options: Record<string, string>; onPick: (key: string) => void; secondary?: boolean }) {
  return (
    <Menu
      label={label}
      trigger={(props) => (
        <button type="button" className={`t-selector ${styles.selector} ${secondary ? styles.selectorSecondary : ""}`} {...props}>
          {label}
          <span className={styles.selectorChevron}>
            <Icon name="chevronDown" size={12} />
          </span>
        </button>
      )}
    >
      {Object.entries(options).map(([key, text]) => (
        <button key={key} type="button" role="menuitem" className={`${shell.menuItem} ${text === label ? shell.menuItemActive : ""}`} onClick={() => onPick(key)}>
          {text}
        </button>
      ))}
    </Menu>
  );
}
