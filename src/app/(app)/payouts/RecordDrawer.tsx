"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { parseIsoDay } from "@/lib/calendar";
import { copy, proposed } from "@/lib/copy";
import { EMPTY, minorToDecimal, type Locale } from "@/lib/format";
import { Button } from "@/ui/Button";
import { DateInput } from "@/ui/DateInput";
import { Field, Input, Select, sentence, Textarea } from "@/ui/Field";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { recordPayoutAction, type PayoutState } from "./actions";
import local from "../expenses/Expenses.module.css";

export type RecordChoice = {
  partnerId: string;
  partnerName: string;
  projects: { id: string; name: string; months: { month: string; label: string; remaining: bigint }[] }[];
};

type Props = {
  choices: RecordChoice[];
  initial: { partnerId: string; projectId: string; period: string } | null;
  methods: string[];
  today: string;
  locale: Locale;
  currency: string;
  closeHref: string;
  /** Micro mode (UF-45): the proof is the partner's invoice, and it's required. */
  invoice: boolean;
};

/** UF-29: Record → partner, project, period, amount (full or partial), date, method, proof → Save. */
export function RecordDrawer({ choices, initial, methods, today, locale, currency, closeHref, invoice }: Props) {
  const router = useRouter();
  const [state, action, saving] = useActionState<PayoutState, FormData>(recordPayoutAction, {});
  const [partnerId, setPartnerId] = useState(initial?.partnerId ?? choices[0]?.partnerId ?? "");
  const partner = choices.find((c) => c.partnerId === partnerId);
  const [projectId, setProjectId] = useState(initial?.projectId ?? partner?.projects[0]?.id ?? "");
  const project = partner?.projects.find((p) => p.id === projectId) ?? partner?.projects[0];
  const [period, setPeriod] = useState(initial?.period ?? "");
  const due = project?.months.find((m) => m.month === period)?.remaining ?? null;
  const typed = (x: bigint) => {
    const s = minorToDecimal(x, currency);
    return locale === "fr-FR" ? s.replace(".", ",") : s;
  };
  const [amount, setAmount] = useState(due !== null && due > 0n ? typed(due) : "");

  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.recorded);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);

  function choosePeriod(next: string) {
    setPeriod(next);
    const remaining = project?.months.find((m) => m.month === next)?.remaining ?? null;
    if (remaining !== null && remaining > 0n) setAmount(typed(remaining));
  }

  return (
    <Drawer
      title={copy.payouts.record}
      closeHref={closeHref}
      footer={
        <Button type="submit" form="record-payout" variant="primary" disabled={saving || !project}>
          {copy.split.save}
        </Button>
      }
    >
      <form id="record-payout" className={styles.stack} onSubmit={submitWith(action)} noValidate>
        <Field label={copy.lexicon.partner} htmlFor="payout-partner">
          <Select
            id="payout-partner"
            name="partnerId"
            value={partnerId}
            invalid={state.error === "partner"}
            onChange={(e) => {
              const next = choices.find((c) => c.partnerId === e.currentTarget.value);
              setPartnerId(e.currentTarget.value);
              setProjectId(next?.projects[0]?.id ?? "");
              setPeriod("");
            }}
          >
            {choices.map((c) => (
              <option key={c.partnerId} value={c.partnerId}>
                {c.partnerName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={copy.filters.project} htmlFor="payout-project">
          <Select id="payout-project" name="projectId" value={project?.id ?? ""} onChange={(e) => (setProjectId(e.currentTarget.value), setPeriod(""))}>
            {(partner?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={sentence(copy.payouts.period)} htmlFor="payout-period">
          <Select id="payout-period" name="period" value={period} onChange={(e) => choosePeriod(e.currentTarget.value)} invalid={state.error === "period"}>
            <option value="">{EMPTY}</option>
            {(project?.months ?? []).map((m) => (
              <option key={m.month} value={m.month}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={sentence(copy.revenue.amount)} htmlFor="payout-amount">
          <Input id="payout-amount" name="amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.currentTarget.value)} invalid={state.error === "amount"} aria-invalid={state.error === "amount" || undefined} />
        </Field>
        <Field label={sentence(copy.revenue.date)} htmlFor="payout-date">
          <DateInput id="payout-date" name="paidAt" label={sentence(copy.revenue.date)} defaultValue={parseIsoDay(today)} locale={locale} />
        </Field>
        <Field label={copy.payouts.method} htmlFor="payout-method">
          <Input id="payout-method" name="method" list="payout-methods" autoComplete="off" />
          <datalist id="payout-methods">
            {methods.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
        <Field label={invoice ? copy.micro.invoice : copy.payouts.proof} htmlFor="payout-proof" error={invoice && state.error === "proof" ? copy.micro.invoice : undefined}>
          <input
            id="payout-proof"
            name="proof"
            type="file"
            required={invoice}
            accept="image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,application/pdf"
            className={`t-body ${local.file} ${state.error === "proof" ? local.fileInvalid : ""}`}
          />
        </Field>
        <Field label={proposed.note} htmlFor="payout-note">
          <Textarea id="payout-note" name="note" rows={2} />
        </Field>
      </form>
    </Drawer>
  );
}
