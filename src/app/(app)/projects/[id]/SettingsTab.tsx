"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import type { LossRule } from "@/engine";
import { parseIsoDay } from "@/lib/calendar";
import { copy, lazy, names, proposed } from "@/lib/copy";
import { EMPTY, type Locale } from "@/lib/format";
import { ACTIVITY_LABELS } from "@/micro/labels";
import { ACTIVITIES, type Activity } from "@/micro/rates";
import { Button } from "@/ui/Button";
import { Field, Select } from "@/ui/Field";
import { checkboxClass, pageStyles as styles } from "@/ui/Page";
import { Segmented } from "@/ui/Segmented";
import { submitWith } from "@/ui/submit";
import { showToast } from "@/ui/ToastHost";
import { mapSourceToProject } from "../../settings/sources/actions";
import { archiveProjectAction, saveProjectAction, type ProjectState } from "../actions";
import { ProjectFields } from "../ProjectForm";
import local from "./Project.module.css";

type SourceView = { id: string; name: string; provider: "stripe" | "revenuecat"; connection: string; projectId: string | null };

type Props = {
  project: {
    id: string;
    name: string;
    icon: string | null;
    startDate: string;
    lossRule: LossRule;
    reimburseFirst: boolean;
    activity: Activity | null;
  };
  /** Micro mode: Activity and Contributions before split (UF-39, MIC-5). */
  micro: { defaultActivity: Activity } | null;
  projects: { id: string; name: string }[];
  sources: SourceView[];
  locale: Locale;
};

const LOSSES: { value: LossRule; label: string }[] = lazy(() => ([
  { value: "carry_forward", label: copy.losses.carryForward },
  { value: "share_losses", label: copy.losses.shareLosses },
  { value: "owner_absorbs", label: copy.losses.ownerAbsorbs },
]));

const sourceName = (s: SourceView) => `${s.provider === "stripe" ? names.stripe : names.revenuecat} · ${s.name}`;

/** Project → Settings: name, icon, start date; Losses and Reimburse first (UF-16); Sources (UF-10); Archive. */
export function SettingsTab({ project, micro, projects, sources, locale }: Props) {
  const router = useRouter();
  const [state, action, saving] = useActionState<ProjectState, FormData>(saveProjectAction, {});
  const [archived, archive, archiving] = useActionState<ProjectState, FormData>(archiveProjectAction, {});
  const [loss, setLoss] = useState<LossRule>(project.lossRule);
  const [name, setName] = useState(project.name);
  const [mapping, setMapping] = useState(false);
  useEffect(() => {
    if (state.saved) showToast(copy.toasts.saved);
  }, [state]);
  useEffect(() => {
    if (archived.saved) router.push("/projects");
  }, [archived, router]);

  async function map(sourceId: string, projectId: string) {
    setMapping(true);
    const form = new FormData();
    form.set("sourceId", sourceId);
    form.set("projectId", projectId);
    await mapSourceToProject(form);
    setMapping(false);
    showToast(copy.toasts.saved);
    router.refresh();
  }

  const mine = sources.filter((s) => s.projectId === project.id);
  const others = sources.filter((s) => s.projectId !== project.id);

  return (
    <div className={local.settings}>
      <form className={styles.stack} onSubmit={submitWith(action)} noValidate>
        <input type="hidden" name="id" value={project.id} />
        <ProjectFields name={name} icon={project.icon ?? "accent"} start={parseIsoDay(project.startDate)} locale={locale} invalid={state.error} onName={setName} />
        <Field label={proposed.losses} htmlFor="project-losses">
          <Segmented name="lossRule" label={proposed.losses} options={LOSSES} value={loss} onChange={setLoss} />
        </Field>
        <label className={styles.inline}>
          <input type="checkbox" name="reimburseFirst" className={checkboxClass} defaultChecked={project.reimburseFirst} />
          <span className="t-body">{copy.losses.reimburseFirst}</span>
        </label>
        {micro ? (
          <>
            <input type="hidden" name="microFields" value="1" />
            <Field label={copy.micro.activity} htmlFor="project-activity">
              <Select id="project-activity" name="activity" defaultValue={project.activity ?? ""}>
                <option value="">{`${ACTIVITY_LABELS[micro.defaultActivity]} · ${copy.settings.workspace}`}</option>
                {ACTIVITIES.map((a) => (
                  <option key={a} value={a}>
                    {ACTIVITY_LABELS[a]}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        ) : null}
        <div className={styles.actions}>
          <Button type="submit" variant="primary" disabled={saving}>
            {copy.split.save}
          </Button>
        </div>
      </form>

      <section className={styles.stack} aria-label={copy.settings.sources}>
        <h2 className={local.sectionTitle}>{copy.settings.sources}</h2>
        <div>
          {mine.length === 0 ? <p className="t-body empty">{EMPTY}</p> : null}
          {mine.map((s) => (
            <div key={s.id} className={local.sourceRow}>
              <span className="t-body">{sourceName(s)}</span>
              <Select aria-label={`${copy.filters.project} · ${s.name}`} value={project.id} disabled={mapping} onChange={(e) => void map(s.id, e.currentTarget.value)}>
                <option value="">{EMPTY}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
          ))}
        </div>
        {others.length > 0 ? (
          <Field label={copy.cards.add} htmlFor="project-add-source">
            <Select id="project-add-source" value="" disabled={mapping} onChange={(e) => e.currentTarget.value && void map(e.currentTarget.value, project.id)}>
              <option value="">{EMPTY}</option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {sourceName(s)}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </section>

      <form action={archive} className={styles.actions}>
        <input type="hidden" name="id" value={project.id} />
        <Button type="submit" disabled={archiving}>
          {copy.projects.archive}
        </Button>
      </form>
    </div>
  );
}
