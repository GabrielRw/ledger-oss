"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { isoDay, type Day } from "@/lib/calendar";
import type { Locale } from "@/lib/format";
import { cleanSegment, daySegments, segmentOrder, segmentsOf, SEGMENT_LENGTH, SEGMENT_PLACEHOLDER, type Segment, type Segments } from "@/lib/month-grid";
import styles from "./DateRangePicker.module.css";

type Props = {
  /** Id of the first segment, for the field's `<label htmlFor>`. */
  id: string;
  /** Form field holding the ISO day ("2025-09-30"), or "" while incomplete. */
  name: string;
  label: string;
  defaultValue: Day | null;
  locale: Locale;
  max?: Day;
  disabled?: boolean;
  onChange?: (d: Day | null) => void;
};

/** Date field (DESIGN.md §8): `09 / 30 / 2025` segments in the locale's order, for forms. */
export function DateInput({ id, name, label, defaultValue, locale, max, disabled, onChange }: Props) {
  const order = segmentOrder(locale);
  const [segments, setSegments] = useState<Segments>(segmentsOf(defaultValue));
  const inputs = useRef<Record<Segment, HTMLInputElement | null>>({ m: null, d: null, y: null });

  useEffect(() => {
    setSegments(segmentsOf(defaultValue));
  }, [defaultValue]);

  const value = daySegments(segments);
  const capped = value !== null && max !== undefined && value > max ? max : value;

  function update(segment: Segment, text: string) {
    const clean = cleanSegment(segment, text);
    const next = { ...segments, [segment]: clean };
    setSegments(next);
    if (clean.length === SEGMENT_LENGTH[segment]) {
      const after = order[order.indexOf(segment) + 1];
      if (after) inputs.current[after]?.focus();
    }
    onChange?.(daySegments(next));
  }

  return (
    <div className={styles.fieldBox} role="group" aria-label={label}>
      <input type="hidden" name={name} value={capped !== null ? isoDay(capped) : ""} />
      {order.map((segment, i) => (
        <Fragment key={segment}>
          {i > 0 ? (
            <span className={styles.slash} aria-hidden="true">
              /
            </span>
          ) : null}
          <input
            id={i === 0 ? id : undefined}
            ref={(el) => {
              inputs.current[segment] = el;
            }}
            className={`${styles.segment} ${segment === "y" ? styles.segmentYear : ""}`}
            inputMode="numeric"
            autoComplete="off"
            disabled={disabled}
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
            }}
          />
        </Fragment>
      ))}
    </div>
  );
}
