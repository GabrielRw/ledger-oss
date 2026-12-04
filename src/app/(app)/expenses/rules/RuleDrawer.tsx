"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { ConfirmModal } from "@/ui/ConfirmModal";
import { Field, Input, Select, sentence } from "@/ui/Field";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { deleteRuleAction, saveRuleAction, type ExpenseState } from "../actions";

type Props = {
  rule: { id: string; match: string; target: string; category: string | null } | null;
  projects: { id: string; name: string }[];
  closeHref: string;
};

/** A vendor rule: vendor text → project (or Shared) and category, applied on import and on Add. */
export function RuleDrawer({ rule, projects, closeHref }: Props) {
  const router = useRouter();
  const [state, action, saving] = useActionState<ExpenseState, FormData>(saveRuleAction, {});
  const [gone, remove, removing] = useActionState<ExpenseState, FormData>(deleteRuleAction, {});
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);
  useEffect(() => {
    if (gone.deleted) router.push(closeHref, { scroll: false });
  }, [gone, router, closeHref]);

  return (
    <Drawer
      title={rule ? rule.match : copy.cards.add}
      closeHref={closeHref}
      footer={
        <>
          {rule ? <Button onClick={() => setConfirm(true)}>{proposed.delete}</Button> : null}
          <Button type="submit" form="rule-form" variant="primary" disabled={saving}>
            {copy.split.save}
          </Button>
        </>
      }
    >
      <form id="rule-form" onSubmit={submitWith(action)} className={styles.stack} noValidate>
        {rule ? <input type="hidden" name="id" value={rule.id} /> : null}
        <Field label={sentence(copy.expenses.vendor)} htmlFor="rule-vendor">
          <Input id="rule-vendor" name="vendor" autoComplete="off" defaultValue={rule?.match ?? ""} invalid={state.error === "vendor"} aria-invalid={state.error === "vendor" || undefined} autoFocus={!rule} />
        </Field>
        <Field label={copy.filters.project} htmlFor="rule-target">
          <Select id="rule-target" name="target" defaultValue={rule?.target ?? ""} invalid={state.error === "project"}>
            <option value="">{copy.expenses.unassigned}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="shared">{copy.expenses.shared}</option>
          </Select>
        </Field>
        <Field label={sentence(copy.expenses.category)} htmlFor="rule-category">
          <Input id="rule-category" name="category" autoComplete="off" defaultValue={rule?.category ?? ""} />
        </Field>
      </form>
      {confirm && rule ? (
        <ConfirmModal title={proposed.delete} onClose={() => setConfirm(false)}>
          <p className="t-body">{rule.match}</p>
          <form action={remove} className={styles.drawerFooter}>
            <input type="hidden" name="id" value={rule.id} />
            <Button type="submit" variant="primary" disabled={removing}>
              {proposed.delete}
            </Button>
          </form>
        </ConfirmModal>
      ) : null}
    </Drawer>
  );
}
