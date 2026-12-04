"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { parseIsoDay } from "@/lib/calendar";
import { copy } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { Button } from "@/ui/Button";
import { Drawer, pageStyles as styles } from "@/ui/Page";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { createProjectAction, type ProjectState } from "./actions";
import { ProjectFields } from "./ProjectForm";

/** UF-09: Projects → New → name, icon, start date → the new project's page. */
export function NewProjectDrawer({ today, locale }: { today: string; locale: Locale }) {
  const router = useRouter();
  const [state, action, saving] = useActionState<ProjectState, FormData>(createProjectAction, {});
  const [name, setName] = useState("");
  useEffect(() => {
    if (state.saved && state.id) {
      showToast(copy.toasts.saved);
      router.push(`/projects/${state.id}`);
    }
  }, [state, router]);
  return (
    <Drawer
      title={copy.projects.new}
      closeHref="/projects"
      footer={
        <Button type="submit" form="new-project" variant="primary" disabled={saving}>
          {copy.split.save}
        </Button>
      }
    >
      <form id="new-project" className={styles.stack} onSubmit={submitWith(action)} noValidate>
        <ProjectFields name={name} icon="accent" start={parseIsoDay(today)} locale={locale} invalid={state.error} onName={setName} />
      </form>
    </Drawer>
  );
}
