"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { mapSource } from "@/ingest/sources";
import { requireCurrent } from "@/lib/current";
import { effectiveAt } from "@/lib/basis";
import { lockedBefore } from "@/split/locks";

export type AssignState = { saved?: true; error?: string };

/**
 * UF-11 / UF-21: put entries on a project. With `always`, the entries'
 * sources (product or app) are mapped so future entries follow.
 */
export async function assignEntries(_prev: AssignState, form: FormData): Promise<AssignState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const ids = String(form.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[0-9a-f-]{36}$/.test(s));
  const projectId = String(form.get("projectId") ?? "");
  const always = form.get("always") === "on";
  if (ids.length === 0 || !/^[0-9a-f-]{36}$/.test(projectId)) return { error: "invalid" };

  const [project] = await db
    .select({ id: schema.project.id })
    .from(schema.project)
    .where(and(eq(schema.project.id, projectId), eq(schema.project.workspaceId, workspace.id)))
    .limit(1);
  if (!project) return { error: "invalid" };

  const entries = await db
    .select({ id: schema.entry.id, sourceId: schema.entry.sourceId, at: effectiveAt(workspace).mapWith((v: string) => new Date(v)) })
    .from(schema.entry)
    .where(and(eq(schema.entry.workspaceId, workspace.id), inArray(schema.entry.id, ids)));
  if (entries.length === 0) return { error: "invalid" };
  // Closed months keep the projects they closed with (UF-26).
  const locked = await lockedBefore(workspace);
  if (locked && entries.some((e) => e.at < locked)) return { error: "closed" };

  await db
    .update(schema.entry)
    .set({ projectId, updatedAt: new Date() })
    .where(and(eq(schema.entry.workspaceId, workspace.id), inArray(schema.entry.id, entries.map((e) => e.id))));

  if (always) {
    const sourceIds = [...new Set(entries.map((e) => e.sourceId).filter((s): s is string => Boolean(s)))];
    for (const sourceId of sourceIds) await mapSource(sourceId, projectId, workspace.id);
  }
  await db.insert(schema.auditLog).values({
    workspaceId: workspace.id,
    actorUserId: session.user.id,
    action: always ? "entries.assign_always" : "entries.assign",
    target: `project:${projectId}`,
    after: { entries: entries.map((e) => e.id) },
  });
  revalidatePath("/revenue", "layout");
  return { saved: true };
}

export async function saveNote(_prev: AssignState, form: FormData): Promise<AssignState> {
  const { workspace } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const id = String(form.get("id") ?? "");
  const note = String(form.get("note") ?? "").slice(0, 2000);
  if (!/^[0-9a-f-]{36}$/.test(id)) return { error: "invalid" };
  await db
    .update(schema.entry)
    .set({ note: note.trim() || null, updatedAt: new Date() })
    .where(and(eq(schema.entry.id, id), eq(schema.entry.workspaceId, workspace.id)));
  revalidatePath("/revenue", "layout");
  return { saved: true };
}
