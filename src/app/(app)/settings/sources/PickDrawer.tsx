"use client";

import { useActionState } from "react";
import { copy } from "@/lib/copy";
import { Button } from "@/ui/Button";
import { checkboxClass, Drawer, pageStyles as styles } from "@/ui/Page";
import { pickProjects, type PickState } from "./actions";

type Props = { grantId: string; projects: { id: string; name: string }[]; closeHref: string };

/** UF-04: the RevenueCat projects the consent covers → pick → Connect. */
export function PickDrawer({ grantId, projects, closeHref }: Props) {
  const [state, action, pending] = useActionState<PickState, FormData>(pickProjects, {});
  return (
    <Drawer
      title={copy.onboarding.projects}
      closeHref={closeHref}
      footer={
        <Button type="submit" form="pick-projects" variant="primary" disabled={pending || projects.length === 0}>
          {copy.sources.connect}
        </Button>
      }
    >
      {/* A plain action form: it works before the page hydrates, and success redirects. */}
      <form id="pick-projects" className={styles.stack} action={action} noValidate>
        <input type="hidden" name="grantId" value={grantId} />
        {projects.map((p) => (
          <label key={p.id} className={styles.inline}>
            <input type="checkbox" name="project" value={p.id} className={checkboxClass} defaultChecked />
            <span className="t-body">{p.name}</span>
          </label>
        ))}
        {state.error ? (
          <p className={styles.error} role="alert">
            {`${copy.toasts.syncFailed}. ${copy.toasts.retry}`}
          </p>
        ) : null}
      </form>
    </Drawer>
  );
}
