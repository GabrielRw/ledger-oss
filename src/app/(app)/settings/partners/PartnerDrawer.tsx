"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { Field, Input } from "@/ui/Field";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { AccessForm } from "./AccessForm";
import { savePartnerAction, type PartnerState } from "./actions";

type Props = {
  partner: { id: string; name: string; email: string | null; taxRate: string | null } | null;
  /** UF-32: whether they can sign in (their user id) or have an invite waiting. */
  access: { memberId: string | null; invited: boolean } | null;
  closeHref: string;
};

export function PartnerDrawer({ partner, access, closeHref }: Props) {
  const router = useRouter();
  const [state, action, saving] = useActionState<PartnerState, FormData>(savePartnerAction, {});
  useEffect(() => {
    if (state.saved) {
      showToast(copy.toasts.saved);
      router.push(closeHref, { scroll: false });
    }
  }, [state, router, closeHref]);

  return (
    <Drawer
      title={partner ? partner.name : copy.split.addPartner}
      closeHref={closeHref}
      footer={
        <Button type="submit" form="partner-form" variant="primary" disabled={saving}>
          {copy.split.save}
        </Button>
      }
    >
      <form id="partner-form" onSubmit={submitWith(action)} className={styles.stack} noValidate>
        {partner ? <input type="hidden" name="id" value={partner.id} /> : null}
        <Field label={proposed.name} htmlFor="partner-name">
          <Input id="partner-name" name="name" autoComplete="off" defaultValue={partner?.name ?? ""} invalid={state.error === "name"} aria-invalid={state.error === "name" || undefined} autoFocus={!partner} />
        </Field>
        <Field label={proposed.email} htmlFor="partner-email">
          <Input id="partner-email" name="email" type="email" autoComplete="off" defaultValue={partner?.email ?? ""} invalid={state.error === "email"} aria-invalid={state.error === "email" || undefined} />
        </Field>
        <Field label={copy.split.rate} htmlFor="partner-rate">
          <Input id="partner-rate" name="taxRate" inputMode="decimal" autoComplete="off" placeholder="32" defaultValue={partner?.taxRate ?? ""} invalid={state.error === "rate"} aria-invalid={state.error === "rate" || undefined} />
        </Field>
      </form>
      {partner && access ? (
        <AccessForm role="cofounder" partnerId={partner.id} email={partner.email} memberId={access.memberId} invited={access.invited} label={proposed.invite} />
      ) : null}
    </Drawer>
  );
}
