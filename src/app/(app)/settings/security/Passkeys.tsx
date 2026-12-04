"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { ConfirmModal } from "@/ui/ConfirmModal";
import { pageStyles as styles } from "@/ui/Page";
import { showToast } from "@/ui/ToastHost";
import { removePasskeyAction, type PasskeyState } from "./actions";

/**
 * PLT-1: Add makes a passkey on this device. Better Auth only lets a session
 * from the last day add one, so an older session gets a sign-in link first.
 */
export function PasskeyAdd({ fresh, email }: { fresh: boolean; email: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState<"sent" | "failed" | null>(null);

  async function add() {
    setPending(true);
    setNote(null);
    if (!fresh) {
      const { error } = await authClient.signIn.magicLink({ email, callbackURL: "/settings/security" });
      setPending(false);
      setNote(error ? "failed" : "sent");
      return;
    }
    const { error } = await authClient.passkey.addPasskey();
    setPending(false);
    if (error) {
      setNote("failed");
      return;
    }
    showToast(copy.toasts.saved);
    router.refresh();
  }

  return (
    <>
      {note === "sent" ? (
        <span className="t-meta" role="status">
          {proposed.linkSent}
        </span>
      ) : null}
      {note === "failed" ? (
        <span className="t-meta" role="alert">
          {proposed.passkeyFailed}. {copy.toasts.retry}
        </span>
      ) : null}
      <Button icon="plus" onClick={() => void add()} disabled={pending}>
        {copy.cards.add}
      </Button>
    </>
  );
}

/** Delete, after a confirmation naming the passkey (DESIGN.md §6 Modal). */
export function PasskeyDelete({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  // The row goes away with the answer, so the toast is shown from here rather than from an effect.
  const [, remove, removing] = useActionState<PasskeyState, FormData>(async (prev, form) => {
    const next = await removePasskeyAction(prev, form);
    if (next.removed) showToast(copy.toasts.saved);
    return next;
  }, {});

  return (
    <>
      <Button onClick={() => setOpen(true)}>{proposed.delete}</Button>
      {open ? (
        <ConfirmModal title={proposed.delete} onClose={() => setOpen(false)}>
          <p className="t-body">{name}</p>
          <form action={remove} className={styles.drawerFooter}>
            <input type="hidden" name="id" value={id} />
            <Button type="submit" variant="primary" disabled={removing}>
              {proposed.delete}
            </Button>
          </form>
        </ConfirmModal>
      ) : null}
    </>
  );
}
