"use client";

import { proposed } from "@/lib/copy";
import { copy } from "@/lib/copy";
import type { Day } from "@/lib/calendar";
import type { Locale } from "@/lib/format";
import { DateInput } from "@/ui/DateInput";
import { Field, Input } from "@/ui/Field";
import { markStyles, ProjectMark } from "@/ui/ProjectMark";

const ICONS = ["accent", "success", "warning", "danger", "neutral"] as const;

/** Name, icon and start date: the fields New and Settings share (UF-09). */
export function ProjectFields({
  name,
  icon,
  start,
  locale,
  invalid,
  onName,
}: {
  name: string;
  icon: string;
  start: Day | null;
  locale: Locale;
  invalid?: string | undefined;
  onName?: (name: string) => void;
}) {
  return (
    <>
      <Field label={proposed.name} htmlFor="project-name">
        <Input id="project-name" name="name" autoComplete="off" defaultValue={name} invalid={invalid === "name"} aria-invalid={invalid === "name" || undefined} onChange={(e) => onName?.(e.currentTarget.value)} />
      </Field>
      <Field label={proposed.icon} htmlFor="project-icon-accent">
        <div className={markStyles.picker} role="radiogroup" aria-label={proposed.icon}>
          {ICONS.map((tint) => (
            <label key={tint} className={markStyles.choice}>
              <input id={`project-icon-${tint}`} type="radio" name="icon" value={tint} defaultChecked={tint === (icon || "accent")} aria-label={tint} />
              <ProjectMark name={name || "·"} icon={tint} size={28} />
            </label>
          ))}
        </div>
      </Field>
      <Field label={copy.datePicker.start} htmlFor="project-start">
        <DateInput id="project-start" name="start" label={copy.datePicker.start} defaultValue={start} locale={locale} />
      </Field>
    </>
  );
}
