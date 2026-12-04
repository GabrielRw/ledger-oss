"use server";

import { revalidatePath } from "next/cache";
import type { FormulaErrorCode, RuleSpec } from "@/engine";
import { parseIsoDay, type Day } from "@/lib/calendar";
import { requireCurrent } from "@/lib/current";
import { PartnerError } from "@/partners/store";
import { archiveProject, createProject, getProject, ICONS, ProjectError, updateProject, type ProjectIcon } from "@/projects/store";
import { ACTIVITIES, type Activity } from "@/micro/rates";
import { addPartnerToProject, saveRuleVersion, SplitError } from "@/split/rules";

/** Projects and their Split (UF-09, UF-12 to UF-16). Owner only; every change is audited by the stores. */

export type ProjectState = { saved?: number; id?: string; error?: "name" | "icon" | "start" | "read_only" | "invalid" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text = (form: FormData, key: string, max = 200) => String(form.get(key) ?? "").slice(0, max);

async function owner() {
  const current = await requireCurrent();
  return current.workspace.role === "owner" ? current : null;
}

function revalidate() {
  revalidatePath("/", "layout");
}

function projectFields(form: FormData): { name: string; icon: ProjectIcon; startDate: Day } | ProjectState["error"] {
  const start = parseIsoDay(text(form, "start", 10));
  if (start === null) return "start";
  const icon = text(form, "icon", 20) as ProjectIcon;
  return { name: text(form, "name", 120), icon: ICONS.includes(icon) ? icon : "accent", startDate: start };
}

/** UF-09: New → name, icon, start date → an empty project. */
export async function createProjectAction(prev: ProjectState, form: FormData): Promise<ProjectState> {
  const current = await owner();
  if (!current) return { error: "read_only" };
  const fields = projectFields(form);
  if (typeof fields !== "object") return { error: fields };
  try {
    const project = await createProject(current.workspace, current.session.user.id, fields);
    revalidate();
    return { saved: (prev.saved ?? 0) + 1, id: project.id };
  } catch (e) {
    if (e instanceof ProjectError) return { error: e.message === "name" || e.message === "icon" ? e.message : "invalid" };
    throw e;
  }
}

/** Settings tab: name, icon, start date, Losses and Reimburse first (UF-16). Open months recalculate on the next read. */
export async function saveProjectAction(prev: ProjectState, form: FormData): Promise<ProjectState> {
  const current = await owner();
  if (!current) return { error: "read_only" };
  const project = await getProject(current.workspace.id, text(form, "id", 40));
  if (!project) return { error: "invalid" };
  const fields = projectFields(form);
  if (typeof fields !== "object") return { error: fields };
  const loss = text(form, "lossRule", 20);
  const lossRule = loss === "share_losses" || loss === "owner_absorbs" ? loss : "carry_forward";
  // Micro mode fields are only on the form in micro mode; elsewhere they stay as they are.
  const micro = form.has("microFields");
  const activity = text(form, "activity", 20) as Activity;
  try {
    await updateProject(current.workspace, current.session.user.id, project, {
      ...fields,
      lossRule,
      reimburseFirst: form.get("reimburseFirst") === "on",
      ...(micro ? { activity: ACTIVITIES.includes(activity) ? activity : null } : {}),
    });
  } catch (e) {
    if (e instanceof ProjectError) return { error: e.message === "name" || e.message === "icon" ? e.message : "invalid" };
    throw e;
  }
  revalidate();
  return { saved: (prev.saved ?? 0) + 1 };
}

export async function archiveProjectAction(_prev: ProjectState, form: FormData): Promise<ProjectState> {
  const current = await owner();
  if (!current) return { error: "read_only" };
  const project = await getProject(current.workspace.id, text(form, "id", 40));
  if (!project) return { error: "invalid" };
  await archiveProject(current.workspace, current.session.user.id, project);
  revalidate();
  return { saved: 1, id: project.id };
}

export type PartnerOnProjectState = { saved?: number; error?: "name" | "email" | "partner" | "read_only" | "invalid" };

/** UF-12: Project → Split → Add partner → an existing partner, or a name and optional email. */
export async function addPartnerAction(prev: PartnerOnProjectState, form: FormData): Promise<PartnerOnProjectState> {
  const current = await owner();
  if (!current) return { error: "read_only" };
  const project = await getProject(current.workspace.id, text(form, "projectId", 40));
  if (!project) return { error: "invalid" };
  const chosen = text(form, "partnerId", 40);
  try {
    await addPartnerToProject(
      current.workspace,
      current.session.user.id,
      project,
      UUID.test(chosen) ? { partnerId: chosen } : { name: text(form, "name", 120), email: text(form, "email", 300) || null },
    );
  } catch (e) {
    if (e instanceof PartnerError) return { error: e.message === "email" ? "email" : "name" };
    if (e instanceof SplitError) return { error: "partner" };
    throw e;
  }
  revalidate();
  return { saved: (prev.saved ?? 0) + 1 };
}

export type RuleState = {
  saved?: number;
  error?: "percent" | "formula" | "closed" | "month" | "partner" | "read_only" | "invalid";
  formulaError?: { code: FormulaErrorCode; start: number; end: number };
};

/** UF-13 to UF-15: Percent (basis and %) or Formula, from an Effective from month. */
export async function saveRuleAction(prev: RuleState, form: FormData): Promise<RuleState> {
  const current = await owner();
  if (!current) return { error: "read_only" };
  const project = await getProject(current.workspace.id, text(form, "projectId", 40));
  const partnerId = text(form, "partnerId", 40);
  if (!project || !UUID.test(partnerId)) return { error: "invalid" };
  const month = text(form, "effectiveFrom", 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { error: "month" };
  const basis = text(form, "basis", 10);
  const spec: RuleSpec =
    text(form, "type", 10) === "formula"
      ? { type: "formula", formula: text(form, "formula", 600) }
      : { type: "percent", basis: basis === "net" || basis === "gross" ? basis : "profit", percent: text(form, "percent", 10) };
  try {
    await saveRuleVersion(current.workspace, current.session.user.id, project, partnerId, spec, month);
  } catch (e) {
    if (e instanceof SplitError) {
      const f = e.formulaError;
      const code = e.message === "percent" || e.message === "formula" || e.message === "closed" || e.message === "partner" ? e.message : "invalid";
      return { error: code, ...(f ? { formulaError: { code: f.code, start: f.start, end: f.end } } : {}) };
    }
    throw e;
  }
  revalidate();
  return { saved: (prev.saved ?? 0) + 1 };
}
