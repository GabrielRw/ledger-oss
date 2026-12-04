"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { Field, Input, Select } from "@/ui/Field";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { addPartnerAction, type PartnerOnProjectState } from "../actions";

/** UF-12: Add partner → someone already in the workspace, or New with a name and an optional email. */
export function AddPartnerDrawer({ projectId, others, closeHref }: { projectId: string; others: { id: string; name: string }[]; closeHref: string }) {
  const router = useRouter();
  const [state, action, saving] = useActionState<PartnerOnProjectState, FormData>(addPartnerAction, {});
  const [choice, setChoice] = useState(others.length > 0 ? (others[0]?.id ?? "new") : "new");
  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);

  return (
    <Drawer
      title={copy.split.addPartner}
      closeHref={closeHref}
      footer={
        <Button type="submit" form="add-partner" variant="primary" disabled={saving}>
          {copy.split.save}
        </Button>
      }
    >
      <form id="add-partner" className={styles.stack} onSubmit={submitWith(action)} noValidate>
        <input type="hidden" name="projectId" value={projectId} />
        {others.length > 0 ? (
          <Field label={copy.lexicon.partner} htmlFor="add-partner-choice">
            <Select id="add-partner-choice" name="partnerId" value={choice} onChange={(e) => setChoice(e.currentTarget.value)}>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="new">{copy.projects.new}</option>
            </Select>
          </Field>
        ) : null}
        {choice === "new" ? (
          <>
            <Field label={proposed.name} htmlFor="add-partner-name">
              <Input id="add-partner-name" name="name" autoComplete="off" autoFocus invalid={state.error === "name"} aria-invalid={state.error === "name" || undefined} />
            </Field>
            <Field label={proposed.email} htmlFor="add-partner-email">
              <Input id="add-partner-email" name="email" type="email" autoComplete="off" invalid={state.error === "email"} aria-invalid={state.error === "email" || undefined} />
            </Field>
          </>
        ) : null}
      </form>
    </Drawer>
  );
}
