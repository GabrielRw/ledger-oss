"use client";

import { useActionState, useEffect, useState } from "react";
import type { Project, Workspace } from "@/db/schema";
import { copy, proposed } from "@/lib/copy";
import { EMPTY, formatDate, formatMoney, formatTime, type Locale } from "@/lib/format";
import type { EntryRow } from "@/lib/queries";
import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { entryBadge, sourceLabel } from "@/ui/entries";
import { Field, Select, sentence, Textarea } from "@/ui/Field";
import { checkboxClass, Drawer, Lines, pageStyles as styles } from "@/ui/Page";
import { Toast } from "@/ui/Toast";
import { assignEntries, saveNote, type AssignState } from "./actions";

type Props = { entry: EntryRow; workspace: Workspace; projects: Project[]; closeHref: string; readOnly: boolean };

/** UF-21: gross, fees, tax, net, source link, project; reassign or add a note. */
export function EntryDrawer({ entry, workspace, projects, closeHref, readOnly }: Props) {
  const locale = workspace.locale as Locale;
  const tz = workspace.timezone;
  const money = (x: bigint) => formatMoney(x, entry.currency, locale);
  const badge = entryBadge(entry.status);
  const [assignState, assignAction, assigning] = useActionState<AssignState, FormData>(assignEntries, {});
  const [noteState, noteAction, savingNote] = useActionState<AssignState, FormData>(saveNote, {});
  const [toasts, setToasts] = useState(0);
  useEffect(() => {
    if (assignState.saved || noteState.saved) setToasts((n) => n + 1);
  }, [assignState, noteState]);

  const lines = [
    { key: sentence(copy.revenue.status), value: <Badge variant={badge.variant}>{badge.label}</Badge> },
    { key: copy.home.grossVolume, value: money(entry.gross) },
    { key: copy.cards.fees, value: money(entry.fee) },
    { key: proposed.tax, value: money(entry.tax) },
    { key: copy.home.netVolume, value: money(entry.net) },
    ...(entry.currency !== workspace.baseCurrency
      ? [{ key: `${copy.home.netVolume} ${workspace.baseCurrency}`, value: `${formatMoney(entry.netBase, workspace.baseCurrency, locale)}${entry.fxRate ? ` · ${entry.fxRate}` : ""}` }]
      : []),
    ...(entry.originalCurrency && entry.originalGross !== null
      ? [{ key: entry.originalCurrency, value: formatMoney(entry.originalGross, entry.originalCurrency, locale) }]
      : []),
    { key: copy.filters.source, value: <SourceLink entry={entry} /> },
    { key: sentence(copy.revenue.date), value: `${formatDate(entry.occurredAt, { locale, timeZone: tz })} · ${formatTime(entry.occurredAt, { locale, timeZone: tz })}` },
  ];

  return (
    <Drawer title={formatMoney(entry.gross, entry.currency, locale)} closeHref={closeHref}>
      <Lines items={lines} />

      <form action={assignAction} className={styles.stack}>
        <input type="hidden" name="ids" value={entry.id} />
        <Field label={copy.filters.project} htmlFor="drawer-project">
          <Select id="drawer-project" name="projectId" defaultValue={entry.projectId ?? ""} disabled={readOnly}>
            <option value="">{EMPTY}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {!readOnly ? (
          <div className={styles.inline}>
            <label className={styles.inline}>
              <input type="checkbox" name="always" className={checkboxClass} />
              <span className="t-body">{copy.revenue.always}</span>
            </label>
            <Button type="submit" variant="primary" disabled={assigning}>
              {copy.revenue.assign}
            </Button>
          </div>
        ) : null}
      </form>

      <form action={noteAction} className={styles.stack}>
        <input type="hidden" name="id" value={entry.id} />
        <Field label={proposed.note} htmlFor="drawer-note">
          <Textarea id="drawer-note" name="note" defaultValue={entry.note ?? ""} rows={3} disabled={readOnly} />
        </Field>
        {!readOnly ? (
          <div className={styles.actions}>
            <Button type="submit" disabled={savingNote}>
              {copy.split.save}
            </Button>
          </div>
        ) : null}
      </form>
      <Toast text={copy.toasts.saved} nonce={toasts} />
    </Drawer>
  );
}

function SourceLink({ entry }: { entry: EntryRow }) {
  const label = sourceLabel(entry);
  const href = providerUrl(entry);
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="t-link">
      {label}
    </a>
  ) : (
    <span>{label}</span>
  );
}

/** Deep link to the object in the provider's dashboard. */
function providerUrl(entry: EntryRow): string | null {
  if (entry.provider === "stripe" && entry.relatedExternalId) {
    const id = entry.relatedExternalId;
    if (id.startsWith("ch_") || id.startsWith("py_")) return `https://dashboard.stripe.com/payments/${id}`;
    if (id.startsWith("re_")) return `https://dashboard.stripe.com/refunds/${id}`;
    if (id.startsWith("dp_") || id.startsWith("du_")) return `https://dashboard.stripe.com/disputes/${id}`;
  }
  return null;
}
