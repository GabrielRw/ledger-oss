import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Project, Workspace } from "@/db/schema";
import { audit } from "@/lib/audit";
import { isoDay, type Day } from "@/lib/calendar";

/** Projects (UF-09, UF-16): name, icon, start date, how losses and partner expenses are handled. */

export class ProjectError extends Error {}

/** Project marks: a letter on one of the status tints (DESIGN.md: no emoji, no illustrations). */
export const ICONS = ["accent", "success", "warning", "danger", "neutral"] as const;
export type ProjectIcon = (typeof ICONS)[number];

export type ProjectInput = { name: string; icon: ProjectIcon; startDate: Day };

function check(input: ProjectInput): ProjectInput {
  const name = input.name.trim();
  if (name === "" || name.length > 80) throw new ProjectError("name");
  if (!ICONS.includes(input.icon)) throw new ProjectError("icon");
  return { ...input, name };
}

export async function getProject(workspaceId: string, id: string): Promise<Project | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db
    .select()
    .from(schema.project)
    .where(and(eq(schema.project.id, id), eq(schema.project.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export async function createProject(workspace: Workspace, actorUserId: string | null, input: ProjectInput): Promise<Project> {
  const v = check(input);
  const [row] = await db
    .insert(schema.project)
    .values({ workspaceId: workspace.id, name: v.name, icon: v.icon, startDate: isoDay(v.startDate) })
    .returning();
  if (!row) throw new ProjectError("insert");
  await audit(workspace.id, actorUserId, "project.create", `project:${row.id}`, { after: { name: row.name, startDate: row.startDate } });
  return row;
}

export type ProjectSettingsInput = ProjectInput & {
  lossRule: Project["lossRule"];
  reimburseFirst: boolean;
  /** Micro mode (UF-39, MIC-5): the project's activity (null = the workspace's) and Contributions before split. */
  activity?: Project["activity"];
};

export async function updateProject(workspace: Workspace, actorUserId: string | null, project: Project, input: ProjectSettingsInput): Promise<Project> {
  const v = check(input);
  const [row] = await db
    .update(schema.project)
    .set({
      name: v.name,
      icon: v.icon,
      startDate: isoDay(v.startDate),
      lossRule: input.lossRule,
      reimburseFirst: input.reimburseFirst,
      ...(input.activity !== undefined ? { activity: input.activity } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.project.id, project.id), eq(schema.project.workspaceId, workspace.id)))
    .returning();
  if (!row) throw new ProjectError("missing");
  await audit(workspace.id, actorUserId, "project.update", `project:${project.id}`, {
    before: { name: project.name, startDate: project.startDate, lossRule: project.lossRule, reimburseFirst: project.reimburseFirst, activity: project.activity },
    after: { name: row.name, startDate: row.startDate, lossRule: row.lossRule, reimburseFirst: row.reimburseFirst, activity: row.activity },
  });
  return row;
}

export async function archiveProject(workspace: Workspace, actorUserId: string | null, project: Project): Promise<void> {
  await db
    .update(schema.project)
    .set({ archivedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.project.id, project.id), eq(schema.project.workspaceId, workspace.id)));
  await audit(workspace.id, actorUserId, "project.archive", `project:${project.id}`, { before: { name: project.name } });
}
