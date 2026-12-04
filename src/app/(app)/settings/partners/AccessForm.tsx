"use client";

import { useActionState, useEffect } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { Field, Input } from "@/ui/Field";
import { pageStyles as styles } from "@/ui/Page";
import { showToast } from "@/ui/ToastHost";
import { inviteAction, removeAccessAction, type InviteState } from "./actions";

/**
 * UF-32 for one person: Invite (by email) while they have no access,
 * Disconnect once they do. Partners are invited from their drawer,
 * accountants from Settings → Data.
 */
export function AccessForm(props: {
  role: "cofounder" | "accountant";
  partnerId?: string;
  /** Prefilled from the partner; editable for an accountant. */
  email: string | null;
  /** Signed in already: their user id, for Disconnect. */
  memberId: string | null;
  invited: boolean;
  label: string;
}) {
  const [sent, invite, inviting] = useActionState<InviteState, FormData>(inviteAction, {});
  const [gone, remove, removing] = useActionState<InviteState, FormData>(removeAccessAction, {});
  useEffect(() => {
    if (sent.sent) showToast(proposed.invited);
  }, [sent]);
  useEffect(() => {
    if (gone.removed) showToast(copy.toasts.saved);
  }, [gone]);

  if (props.memberId) {
    return (
      <form action={remove} className={styles.actions} aria-label={props.label}>
        <input type="hidden" name="userId" value={props.memberId} />
        <Button type="submit" disabled={removing}>
          {copy.sources.disconnect}
        </Button>
      </form>
    );
  }
  return (
    <form action={invite} className={styles.stack} aria-label={props.label}>
      <input type="hidden" name="role" value={props.role} />
      {props.partnerId ? <input type="hidden" name="partnerId" value={props.partnerId} /> : null}
      {props.role === "accountant" ? (
        <Field label={props.label} htmlFor="invite-email" error={sent.error === "email" ? proposed.email : undefined}>
          <Input id="invite-email" name="email" type="email" autoComplete="off" placeholder={proposed.email} invalid={sent.error === "email"} />
        </Field>
      ) : (
        <input type="hidden" name="email" value={props.email ?? ""} />
      )}
      <div className={styles.actions}>
        <Button type="submit" disabled={inviting || (props.role === "cofounder" && !props.email)}>
          {proposed.invite}
        </Button>
        {props.invited || sent.sent ? <span className="t-meta">{proposed.invited}</span> : null}
      </div>
    </form>
  );
}
