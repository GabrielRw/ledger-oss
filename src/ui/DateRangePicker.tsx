"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { addMonths, isoDay, parseIsoDay, startOfMonth, type Day } from "@/lib/calendar";
import { copy } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import {
  cleanSegment,
  dayAccessibleName,
  daySegments,
  monthGrid,
  monthLabel,
  segmentOrder,
  segmentsOf,
  SEGMENT_LENGTH,
  SEGMENT_PLACEHOLDER,
  weekdayLabels,
  type Segment,
  type Segments,
} from "@/lib/month-grid";
import { PRESET_LABELS, presetRange, RANGE_PRESETS, type RangePreset } from "@/lib/ranges";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { ChipBody, chipClass } from "./Page";
import shell from "./shell/Shell.module.css";
import styles from "./DateRangePicker.module.css";

type Props = {
  /** What the chip shows: "Last 7 days", "Sep 30 – Oct 6". */
  label: string;
  /** The applied range: a preset, or custom ISO days. */
  preset: RangePreset | null;
  start: string;
  end: string;
  today: string;
  /** First day with data, for All time. */
  earliest: string | null;
  /** The page's default range: Apply after Clear goes back to it. */
  fallback: RangePreset;
  locale: Locale;
  /** Page path and the other search params to keep. */
  path: string;
  params: Record<string, string | undefined>;
};

type Draft = { preset: RangePreset | null; start: Day | null; end: Day | null };

const RANGE_KEYS = new Set(["range", "from", "to"]);

/** The left month of the pair: the end's month sits on the right, as in the date picker design. */
const leftMonthFor = (end: Day) => addMonths(startOfMonth(end), -1);

/** Date range chip and popover (DESIGN.md §6). Apply navigates; Esc and click-outside cancel. */
export function DateRangePicker(props: Props) {
  const router = useRouter();
  const today = parseIsoDay(props.today) as Day;
  const earliest = parseIsoDay(props.earliest);
  const applied: Draft = { preset: props.preset, start: parseIsoDay(props.start), end: parseIsoDay(props.end) };

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(applied);
  const [hover, setHover] = useState<Day | null>(null);
  const [view, setView] = useState<Day>(leftMonthFor(applied.end ?? today));
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const id = useId();

  function show() {
    setDraft(applied);
    setView(leftMonthFor(applied.end ?? today));
    setHover(null);
    setOpen(true);
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      }
    }
    function onPointer(e: MouseEvent) {
      if (anchor.current && !anchor.current.contains(e.target as Node)) close(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  function choosePreset(preset: RangePreset) {
    const r = presetRange(preset, today, earliest);
    setDraft({ preset, start: r.start, end: r.end });
    setView(leftMonthFor(r.end));
  }

  function chooseDay(d: Day) {
    setDraft((cur) => {
      if (cur.start === null || cur.end !== null || d < cur.start) return { preset: null, start: d, end: null };
      return { preset: null, start: cur.start, end: d };
    });
  }

  function typeDay(which: "start" | "end", d: Day) {
    setDraft((cur) => {
      const start = which === "start" ? d : cur.start;
      const end = which === "end" ? d : cur.end;
      if (start !== null && end !== null && start > end) return { preset: null, start: end, end: start };
      return { preset: null, start, end };
    });
    const shown = which === "end" ? d : (draft.end ?? d);
    setView(leftMonthFor(shown));
  }

  function apply() {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(props.params)) if (v && !RANGE_KEYS.has(k)) params.set(k, v);
    if (draft.preset) {
      if (draft.preset !== props.fallback) params.set("range", draft.preset);
    } else if (draft.start !== null) {
      params.set("from", isoDay(draft.start));
      params.set("to", isoDay(draft.end ?? draft.start));
    }
    const qs = params.toString();
    router.push(qs ? `${props.path}?${qs}` : props.path, { scroll: false });
    close(true);
  }

  const onFieldKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      apply();
    }
  };

  // While picking the end, the band follows the pointer.
  const bandEnd = draft.start !== null && draft.end === null && hover !== null && hover > draft.start ? hover : draft.end;
  const rightMonth = addMonths(view, 1);
  const canGoForward = rightMonth < startOfMonth(today);

  return (
    <div className={styles.anchor} ref={anchor}>
      <button
        ref={trigger}
        type="button"
        className={chipClass}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close(false) : show())}
      >
        <ChipBody label={copy.filters.dateRange} value={props.label} />
      </button>
      {open ? (
        <div id={id} role="dialog" aria-label={copy.filters.dateRange} className={styles.popover}>
          <div className={styles.presets}>
            {RANGE_PRESETS.map((p, i) => (
              <button
                key={p}
                ref={(el) => {
                  if (i === 0 || p === draft.preset) first.current = el;
                }}
                type="button"
                aria-pressed={draft.preset === p}
                className={`${styles.preset} ${draft.preset === p ? styles.presetActive : ""}`}
                onClick={() => choosePreset(p)}
              >
                {PRESET_LABELS[p]}
              </button>
            ))}
          </div>

          <div className={styles.main}>
            <div className={styles.fields}>
              <DateField label={copy.datePicker.start} value={draft.start} max={today} locale={props.locale} onDay={(d) => typeDay("start", d)} onKeyDown={onFieldKey} />
              <DateField label={copy.datePicker.end} value={draft.end} max={today} locale={props.locale} onDay={(d) => typeDay("end", d)} onKeyDown={onFieldKey} />
            </div>

            <div className={styles.months} onMouseLeave={() => setHover(null)}>
              {[view, rightMonth].map((month, i) => (
                <Month
                  key={isoDay(month)}
                  month={month}
                  today={today}
                  earliest={earliest}
                  locale={props.locale}
                  draft={draft}
                  bandEnd={bandEnd}
                  onDay={chooseDay}
                  onHover={setHover}
                  onJump={(m) => setView(i === 0 ? m : addMonths(m, -1))}
                  prev={i === 0 ? () => setView(addMonths(view, -1)) : undefined}
                  next={i === 1 ? () => setView(addMonths(view, 1)) : undefined}
                  nextDisabled={!canGoForward}
                  second={i === 1}
                />
              ))}
            </div>

            <div className={styles.footer}>
              <Button onClick={() => setDraft({ preset: null, start: null, end: null })}>{copy.datePicker.clear}</Button>
              <Button variant="primary" onClick={apply}>
                {copy.datePicker.apply}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type MonthProps = {
  month: Day;
  today: Day;
  earliest: Day | null;
  locale: Locale;
  draft: Draft;
  bandEnd: Day | null;
  onDay: (d: Day) => void;
  onHover: (d: Day | null) => void;
  onJump: (month: Day) => void;
  prev?: () => void;
  next?: () => void;
  nextDisabled: boolean;
  second: boolean;
};

function Month({ month, today, earliest, locale, draft, bandEnd, onDay, onHover, onJump, prev, next, nextDisabled, second }: MonthProps) {
  const rows = monthGrid(month, locale);
  const title = monthLabel(month, locale);
  const start = draft.start;
  return (
    <div className={styles.month} data-second={second || undefined}>
      <div className={styles.monthHead}>
        {prev ? (
          <button type="button" className={`${styles.nav} ${styles.navPrev}`} onClick={prev} aria-label={monthLabel(addMonths(month, -1), locale)}>
            <Icon name="chevronLeft" size={16} />
          </button>
        ) : null}
        <MonthJump title={title} month={month} today={today} earliest={earliest} locale={locale} onJump={onJump} />
        {next ? (
          <button type="button" className={`${styles.nav} ${styles.navNext}`} onClick={next} disabled={nextDisabled} aria-label={monthLabel(addMonths(month, 1), locale)}>
            <Icon name="chevronRight" size={16} />
          </button>
        ) : null}
      </div>
      <table className={styles.grid} aria-label={title}>
        <thead>
          <tr>
            {weekdayLabels(locale).map((w) => (
              <th key={w} scope="col" className={styles.weekday}>
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.map((d, c) => {
                if (d === null) return <td key={c} className={styles.cell} />;
                const isStart = start !== null && d === start;
                const isEnd = bandEnd !== null && d === bandEnd;
                const between = start !== null && bandEnd !== null && d > start && d < bandEnd;
                const banded = start !== null && bandEnd !== null && bandEnd > start && (between || isStart || isEnd);
                const firstOfRow = c === 0 || row[c - 1] === null;
                const lastOfRow = c === 6 || row[c + 1] === null || row[c + 1] === undefined;
                const future = d > today;
                return (
                  <td key={c} className={styles.cell}>
                    {banded ? (
                      <span
                        aria-hidden="true"
                        className={[
                          styles.band,
                          isStart ? styles.bandFromMiddle : "",
                          isEnd ? styles.bandToMiddle : "",
                          firstOfRow && !isStart ? styles.bandRoundLeft : "",
                          lastOfRow && !isEnd ? styles.bandRoundRight : "",
                        ].join(" ")}
                      />
                    ) : null}
                    <button
                      type="button"
                      className={`${styles.day} ${isStart || isEnd ? styles.dayEdge : between ? styles.dayBetween : ""}`}
                      disabled={future}
                      aria-pressed={isStart || isEnd || between}
                      aria-label={dayAccessibleName(d, locale)}
                      onClick={() => onDay(d)}
                      onMouseEnter={() => onHover(d)}
                    >
                      {Number(isoDay(d).slice(8))}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "September 2025 ▾": jump to another month (back to the first data, or three years). */
function MonthJump({ title, month, today, earliest, locale, onJump }: { title: string; month: Day; today: Day; earliest: Day | null; locale: Locale; onJump: (m: Day) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  const months: Day[] = [];
  const oldest = startOfMonth(earliest !== null && earliest < addMonths(today, -36) ? earliest : addMonths(today, -36));
  for (let m = startOfMonth(today); m >= oldest; m = addMonths(m, -1)) months.push(m);

  return (
    <div className={styles.jump} ref={ref}>
      <button type="button" className={`t-popover-heading ${styles.monthTitle}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {title}
        <Icon name="chevronDown" size={12} />
      </button>
      {open ? (
        <div role="menu" aria-label={title} className={`${shell.menu} ${styles.jumpMenu}`}>
          {months.map((m) => (
            <button
              key={isoDay(m)}
              type="button"
              role="menuitem"
              className={`${shell.menuItem} ${m === startOfMonth(month) ? shell.menuItemActive : ""}`}
              onClick={() => {
                onJump(m);
                setOpen(false);
              }}
            >
              {monthLabel(m, locale)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type FieldProps = {
  label: string;
  value: Day | null;
  max: Day;
  locale: Locale;
  onDay: (d: Day) => void;
  onKeyDown: (e: ReactKeyboardEvent) => void;
};

/** Start / End: `MM / DD / YYYY` segments; a complete, real date updates the calendar. */
function DateField({ label, value, max, locale, onDay, onKeyDown }: FieldProps) {
  const order = segmentOrder(locale);
  const [segments, setSegments] = useState<Segments>(segmentsOf(value));
  const inputs = useRef<Record<Segment, HTMLInputElement | null>>({ m: null, d: null, y: null });

  useEffect(() => {
    setSegments(segmentsOf(value));
  }, [value]);

  function update(segment: Segment, text: string) {
    const clean = cleanSegment(segment, text);
    const next = { ...segments, [segment]: clean };
    setSegments(next);
    if (clean.length === SEGMENT_LENGTH[segment]) {
      const after = order[order.indexOf(segment) + 1];
      if (after) inputs.current[after]?.focus();
    }
    const d = daySegments(next);
    if (d !== null) onDay(d > max ? max : d);
  }

  return (
    <div className={styles.field} role="group" aria-label={label}>
      <span className="t-label">{label}</span>
      <div className={styles.fieldBox}>
        {order.map((segment, i) => (
          <Fragment key={segment}>
            {i > 0 ? (
              <span className={styles.slash} aria-hidden="true">
                /
              </span>
            ) : null}
            <input
              ref={(el) => {
                inputs.current[segment] = el;
              }}
              className={`${styles.segment} ${segment === "y" ? styles.segmentYear : ""}`}
              inputMode="numeric"
              autoComplete="off"
              value={segments[segment]}
              placeholder={SEGMENT_PLACEHOLDER[segment]}
              aria-label={`${label} ${SEGMENT_PLACEHOLDER[segment]}`}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => update(segment, e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && segments[segment] === "" && i > 0) {
                  const before = order[i - 1];
                  if (before) inputs.current[before]?.focus();
                }
                onKeyDown(e);
              }}
            />
          </Fragment>
        ))}
      </div>
    </div>
  );
}
