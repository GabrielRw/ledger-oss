"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { copy } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { Drawer, Lines } from "@/ui/Page";
import { archiveRecurringAction, type ExpenseState } from "../actions";

type Props = { id: string; title: string; lines: { key: string; value: string }[]; closeHref: string; readOnly: boolean };

/** A recurring expense: what it posts and when; Archive stops it, what it posted stays. */
export function RecurringDrawer({ id, title, lines, closeHref, readOnly }: Props) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ExpenseState, FormData>(archiveRecurringAction, {});
  useEffect(() => {
    if (state.deleted) router.push(closeHref, { scroll: false });
  }, [state, router, closeHref]);

  return (
    <Drawer
      title={title}
      closeHref={closeHref}
      footer={
        readOnly ? null : (
          <form action={action}>
            <input type="hidden" name="id" value={id} />
            <Button type="submit" disabled={pending}>
              {copy.projects.archive}
            </Button>
          </form>
        )
      }
    >
      <Lines items={lines} />
    </Drawer>
  );
}
