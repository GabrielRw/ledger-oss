"use client";

import { useActionState, useRef, useState } from "react";
import { copy, proposed } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { ConfirmModal } from "@/ui/ConfirmModal";
import { Field, Input } from "@/ui/Field";
import { pageStyles as styles } from "@/ui/Page";
import { StepUp } from "@/ui/StepUp";
import { deleteWorkspaceAction, type DeleteState } from "./actions";

/**
 * UF-38: Delete workspace asks for the workspace's name, then the re-auth
 * step; back from the emailed link the confirmation opens by itself.
 */
export function DeleteWorkspace({ name, passkey, confirm }: { name: string; passkey: boolean; confirm: boolean }) {
  const [open, setOpen] = useState(confirm);
  const [typed, setTyped] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<DeleteState, FormData>(deleteWorkspaceAction, {});
  const matches = typed.trim() === name.trim();

  return (
    <>
      <Button onClick={() => setOpen(true)}>{copy.settings.deleteWorkspace}</Button>
      {open ? (
        <ConfirmModal title={copy.settings.deleteWorkspace} onClose={() => setOpen(false)}>
          <p className="t-body">{name}</p>
          <form ref={form} action={action} className={styles.stack}>
            <Field label={proposed.name} htmlFor="delete-name" error={state.error === "name" ? proposed.name : undefined}>
              <Input
                id="delete-name"
                name="name"
                autoComplete="off"
                placeholder={name}
                value={typed}
                onChange={(e) => setTyped(e.currentTarget.value)}
                readOnly={Boolean(state.linkSent)}
                invalid={state.error === "name"}
              />
            </Field>
            <div className={styles.drawerFooter} hidden={Boolean(state.linkSent)}>
              <Button type="submit" variant="primary" disabled={pending || !matches}>
                {copy.settings.deleteWorkspace}
              </Button>
            </div>
          </form>
          {state.linkSent ? <StepUp passkey={passkey} onDone={() => form.current?.requestSubmit()} /> : null}
        </ConfirmModal>
      ) : null}
    </>
  );
}
