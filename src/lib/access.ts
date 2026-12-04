import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import type { Membership } from "@/db/schema";
import { requireCurrent, type Current } from "./current";

/**
 * Who may see and do what (SPEC.md → Security; TEAM-1). The owner runs the
 * workspace. A partner (membership role `cofounder`) signs in to read their
 * own projects: Home, their payouts, their statements, nothing to change. An
 * accountant reads everything and exports, and changes nothing.
 */

export type Role = Membership["role"];
export type Section = "revenue" | "expenses" | "projects" | "payouts" | "reports" | "settings";

export type Access = {
  role: Role;
  /** The projects this person may see; null means every project. */
  projectIds: string[] | null;
  /** A partner's own partner record: their shares, payouts and statements. */
  partnerId: string | null;
  canEdit: boolean;
  canExport: boolean;
  sections: ReadonlySet<Section>;
};

const ALL: readonly Section[] = ["revenue", "expenses", "projects", "payouts", "reports", "settings"];

export function sectionsFor(role: Role): ReadonlySet<Section> {
  if (role === "owner") return new Set(ALL);
  if (role === "accountant") return new Set<Section>(["revenue", "expenses", "projects", "payouts", "reports"]);
  return new Set<Section>(["payouts", "reports"]);
}

export async function accessFor(workspaceId: string, userId: string, role: Role): Promise<Access> {
  const base = { role, canEdit: role === "owner", canExport: role !== "cofounder", sections: sectionsFor(role) };
  if (role !== "cofounder") return { ...base, projectIds: null, partnerId: null };
  const [partner] = await db
    .select({ id: schema.partner.id })
    .from(schema.partner)
    .where(and(eq(schema.partner.workspaceId, workspaceId), eq(schema.partner.userId, userId), isNull(schema.partner.archivedAt)))
    .limit(1);
  if (!partner) return { ...base, projectIds: [], partnerId: null };
  const rows = await db
    .select({ projectId: schema.projectPartner.projectId })
    .from(schema.projectPartner)
    .innerJoin(schema.project, eq(schema.projectPartner.projectId, schema.project.id))
    .where(and(eq(schema.projectPartner.workspaceId, workspaceId), eq(schema.projectPartner.partnerId, partner.id), isNull(schema.project.archivedAt)));
  return { ...base, projectIds: rows.map((r) => r.projectId), partnerId: partner.id };
}

/** The session, the workspace and what this person may do in it, once per request. */
export const currentAccess = cache(async (): Promise<Current & { access: Access }> => {
  const current = await requireCurrent();
  return { ...current, access: await accessFor(current.workspace.id, current.session.user.id, current.workspace.role) };
});

/** Section layouts call this: anyone without the section goes Home. */
export async function requireSection(section: Section): Promise<Current & { access: Access }> {
  const current = await currentAccess();
  if (!current.access.sections.has(section)) redirect("/");
  return current;
}

/** Whether a project is one this person may see. */
export function canSeeProject(access: Pick<Access, "projectIds">, projectId: string | null): boolean {
  return access.projectIds === null || (projectId !== null && access.projectIds.includes(projectId));
}
