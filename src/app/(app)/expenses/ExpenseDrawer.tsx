"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import type { AllocationMode } from "@/lib/allocation";
import { matchRule, type VendorRule } from "@/lib/bank";
import { parseIsoDay, type Day } from "@/lib/calendar";
import { copy, lazy, proposed } from "@/lib/copy";
import { EMPTY, formatMoney, minorToDecimal, type Locale } from "@/lib/format";
import { Button } from "@/ui/Button";
import { ConfirmModal } from "@/ui/ConfirmModal";
import { DateInput } from "@/ui/DateInput";
import { Field, Input, Select, sentence, Textarea } from "@/ui/Field";
import { checkboxClass, Drawer, pageStyles as styles } from "@/ui/Page";
import { Segmented } from "@/ui/Segmented";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { deleteExpenseAction, saveExpense, type ExpenseState } from "./actions";
import local from "./Expenses.module.css";

export type DrawerExpense = {
  id: string;
  date: string;
  amount: bigint;
  currency: string;
  vendor: string;
  category: string | null;
  note: string | null;
  projectId: string | null;
  shared: boolean;
  allocation: AllocationMode | null;
  allocationCustom: Record<string, string> | null;
  paidByPartnerId: string | null;
  receipt: { id: string; name: string } | null;
  repeat: { cadence: "monthly" | "yearly"; amortize: boolean } | null;
};

type Props = {
  /** Null: Add. */
  expense: DrawerExpense | null;
  workspace: { name: string; baseCurrency: string; locale: Locale; sharedAllocation: AllocationMode };
  projects: { id: string; name: string; archived: boolean }[];
  partners: { id: string; name: string }[];
  categories: string[];
  currencies: readonly string[];
  rules: VendorRule[];
  today: string;
  closeHref: string;
  readOnly: boolean;
};

const MODES: { value: AllocationMode; label: string }[] = lazy(() => ([
  { value: "even", label: copy.expenses.even },
  { value: "by_revenue", label: copy.expenses.byRevenue },
  { value: "custom", label: copy.expenses.custom },
  { value: "owner_pays", label: copy.expenses.ownerPays },
]));

function targetOf(e: DrawerExpense | null): string {
  if (!e) return "";
  if (e.projectId) return e.projectId;
  return e.shared ? "shared" : "";
}

/** "1250.00" → "1250,00" where the comma is the decimal mark. */
function typed(amount: bigint, currency: string, locale: Locale): string {
  const s = minorToDecimal(amount, currency);
  return locale === "fr-FR" ? s.replace(".", ",") : s;
}

/** UF-22, UF-23, UF-25: add or edit an expense, place it, share it, repeat it. */
export function ExpenseDrawer({ expense, workspace, projects, partners, categories, currencies, rules, today, closeHref, readOnly }: Props) {
  const router = useRouter();
  const locale = workspace.locale;
  const [state, action, saving] = useActionState<ExpenseState, FormData>(saveExpense, {});
  const [deleted, deleteAction, deleting] = useActionState<ExpenseState, FormData>(deleteExpenseAction, {});
  const [target, setTarget] = useState(targetOf(expense));
  const [targetTouched, setTargetTouched] = useState(expense !== null);
  const [mode, setMode] = useState<AllocationMode>(expense?.allocation ?? workspace.sharedAllocation);
  const [category, setCategory] = useState(expense?.category ?? "");
  const [repeat, setRepeat] = useState<"" | "monthly" | "yearly">("");
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);
  useEffect(() => {
    if (deleted.deleted) router.push(closeHref, { scroll: false });
  }, [deleted, router, closeHref]);

  // A vendor with a rule fills in its project and category, until the owner picks one.
  function applyRule(vendor: string) {
    const rule = matchRule(vendor, rules);
    if (!rule) return;
    if (!targetTouched) setTarget(rule.projectId ?? (rule.shared ? "shared" : ""));
    if (category === "" && rule.category) setCategory(rule.category);
  }

  const invalid = state.error;
  const shown = projects.filter((p) => !p.archived || p.id === expense?.projectId);
  const active = projects.filter((p) => !p.archived);
  const title = expense ? formatMoney(expense.amount, expense.currency, locale) : copy.cards.add;
  const date = expense ? parseIsoDay(expense.date) : parseIsoDay(today);

  return (
    <Drawer
      title={title}
      closeHref={closeHref}
      footer={
        readOnly ? null : (
          <>
            {expense ? (
              <Button onClick={() => setConfirm(true)} disabled={deleting}>
                {proposed.delete}
              </Button>
            ) : null}
            <Button type="submit" form="expense-form" variant="primary" disabled={saving}>
              {copy.split.save}
            </Button>
          </>
        )
      }
    >
      <form id="expense-form" onSubmit={submitWith(action)} className={styles.stack} noValidate>
        {expense ? <input type="hidden" name="id" value={expense.id} /> : null}

        <div className={local.pair}>
          <Field label={sentence(copy.revenue.amount)} htmlFor="expense-amount">
            <Input
              id="expense-amount"
              name="amount"
              inputMode="decimal"
              autoComplete="off"
              defaultValue={expense ? typed(expense.amount, expense.currency, locale) : ""}
              invalid={invalid === "amount"}
              aria-invalid={invalid === "amount" || undefined}
              disabled={readOnly}
              autoFocus={!expense}
            />
          </Field>
          <Field label={proposed.currency} htmlFor="expense-currency">
            <Select id="expense-currency" name="currency" defaultValue={expense?.currency ?? workspace.baseCurrency} invalid={invalid === "currency"} disabled={readOnly}>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label={sentence(copy.revenue.date)} htmlFor="expense-date">
          <DateInput id="expense-date" name="date" label={sentence(copy.revenue.date)} defaultValue={date as Day | null} locale={locale} disabled={readOnly} />
        </Field>

        <Field label={sentence(copy.expenses.vendor)} htmlFor="expense-vendor">
          <Input
            id="expense-vendor"
            name="vendor"
            autoComplete="off"
            defaultValue={expense?.vendor ?? ""}
            invalid={invalid === "vendor"}
            aria-invalid={invalid === "vendor" || undefined}
            disabled={readOnly}
            onBlur={(e) => applyRule(e.currentTarget.value)}
          />
        </Field>

        <Field label={copy.filters.project} htmlFor="expense-target">
          <Select
            id="expense-target"
            name="target"
            value={target}
            invalid={invalid === "project"}
            disabled={readOnly}
            onChange={(e) => {
              setTarget(e.currentTarget.value);
              setTargetTouched(true);
            }}
          >
            <option value="">{copy.expenses.unassigned}</option>
            {shown.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="shared">{copy.expenses.shared}</option>
          </Select>
        </Field>

        {target === "shared" ? (
          <div className={styles.stack}>
            <Segmented name="allocation" label={copy.expenses.shared} options={MODES} value={mode} onChange={setMode} disabled={readOnly} />
            {mode === "custom" ? (
              <div className={local.percents} role="group" aria-label={copy.expenses.custom}>
                {active.map((p) => (
                  <Field key={p.id} label={p.name} htmlFor={`custom-${p.id}`}>
                    <div className={local.percent}>
                      <Input
                        id={`custom-${p.id}`}
                        name={`custom:${p.id}`}
                        inputMode="decimal"
                        autoComplete="off"
                        defaultValue={expense?.allocationCustom?.[p.id] ?? ""}
                        invalid={invalid === "custom"}
                        aria-invalid={invalid === "custom" || undefined}
                        disabled={readOnly}
                      />
                      <span className="t-body" aria-hidden="true">
                        %
                      </span>
                    </div>
                  </Field>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <Field label={sentence(copy.expenses.paidBy)} htmlFor="expense-paid-by">
          <Select id="expense-paid-by" name="paidBy" defaultValue={expense?.paidByPartnerId ?? ""} invalid={invalid === "partner"} disabled={readOnly}>
            <option value="">{workspace.name}</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={sentence(copy.expenses.category)} htmlFor="expense-category">
          <Input id="expense-category" name="category" list="expense-categories" autoComplete="off" value={category} onChange={(e) => setCategory(e.currentTarget.value)} disabled={readOnly} />
          <datalist id="expense-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>

        <Field label={proposed.note} htmlFor="expense-note">
          <Textarea id="expense-note" name="note" rows={2} defaultValue={expense?.note ?? ""} disabled={readOnly} />
        </Field>

        <Field label={copy.expenses.receipt} htmlFor="expense-receipt">
          {expense?.receipt ? (
            <a href={`/api/files/${expense.receipt.id}`} target="_blank" rel="noreferrer" className="t-link">
              {expense.receipt.name}
            </a>
          ) : null}
          {readOnly ? null : (
            <input
              id="expense-receipt"
              name="receipt"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,application/pdf"
              className={`t-body ${local.file} ${invalid === "receipt" ? local.fileInvalid : ""}`}
              aria-invalid={invalid === "receipt" || undefined}
            />
          )}
        </Field>

        {expense ? (
          expense.repeat ? (
            <Field label={copy.expenses.repeat} htmlFor="expense-repeat-view">
              <a id="expense-repeat-view" href="/expenses/recurring" className="t-link">
                {expense.repeat.cadence === "yearly" ? proposed.yearly : copy.filters.monthly}
                {expense.repeat.amortize ? ` · ${copy.expenses.amortize}` : ""}
              </a>
            </Field>
          ) : null
        ) : (
          <div className={local.pair}>
            <Field label={copy.expenses.repeat} htmlFor="expense-repeat">
              <Select id="expense-repeat" name="repeat" value={repeat} onChange={(e) => setRepeat(e.currentTarget.value as typeof repeat)} invalid={invalid === "repeat"}>
                <option value="">{EMPTY}</option>
                <option value="monthly">{copy.filters.monthly}</option>
                <option value="yearly">{proposed.yearly}</option>
              </Select>
            </Field>
            <label className={`${styles.inline} ${local.amortize}`}>
              <input type="checkbox" name="amortize" className={checkboxClass} disabled={repeat !== "yearly"} />
              <span className={`t-body ${repeat !== "yearly" ? "empty" : ""}`}>{copy.expenses.amortize}</span>
            </label>
          </div>
        )}
      </form>

      {confirm && expense ? (
        <ConfirmModal title={proposed.delete} onClose={() => setConfirm(false)}>
          <p className="t-body">
            {expense.vendor} · {formatMoney(expense.amount, expense.currency, locale)}
          </p>
          <form action={deleteAction} className={styles.drawerFooter}>
            <input type="hidden" name="id" value={expense.id} />
            <Button type="submit" variant="primary" disabled={deleting}>
              {proposed.delete}
            </Button>
          </form>
        </ConfirmModal>
      ) : null}
    </Drawer>
  );
}
