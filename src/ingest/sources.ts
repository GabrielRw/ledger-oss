import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection, Source } from "@/db/schema";
import { effectiveAt } from "@/lib/basis";
import { lockedBefore } from "@/split/locks";
import type { SourceKey } from "./types";

/** Insert or refresh the sources a provider exposes; returns them keyed by `${kind}:${externalId}`. */
export async function upsertSources(conn: Connection, keys: readonly SourceKey[]): Promise<Map<string, Source>> {
  const out = new Map<string, Source>();
  if (keys.length === 0) return out;
  const unique = new Map<string, SourceKey>();
  for (const k of keys) unique.set(`${k.kind}:${k.externalId}`, k);
  for (const key of unique.values()) {
    const [row] = await db
      .insert(schema.source)
      .values({
        workspaceId: conn.workspaceId,
        connectionId: conn.id,
        kind: key.kind,
        externalId: key.externalId,
        name: key.name ?? key.externalId,
        details: key.details ?? null,
      })
      .onConflictDoUpdate({
        target: [schema.source.connectionId, schema.source.kind, schema.source.externalId],
        set: {
          name: key.name ?? key.externalId,
          ...(key.details ? { details: key.details } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    if (row) out.set(`${key.kind}:${key.externalId}`, row);
  }
  return out;
}

export async function sourcesForConnection(connectionId: string): Promise<Source[]> {
  return db.select().from(schema.source).where(eq(schema.source.connectionId, connectionId));
}

/**
 * The project an entry belongs to, from its source. A product or app
 * inherits from its account or RevenueCat project when it has no mapping.
 * Returns null → unmapped.
 */
export function resolveProjectId(source: Source | null | undefined, all: readonly Source[]): string | null {
  if (!source) return null;
  if (source.projectId) return source.projectId;
  const parentKind = source.kind === "stripe_product" ? "stripe_account" : source.kind === "rc_app" ? "rc_project" : null;
  if (!parentKind) return null;
  const parent = all.find((s) => s.connectionId === source.connectionId && s.kind === parentKind);
  return parent?.projectId ?? null;
}

/**
 * PRJ-1: each RevenueCat app and Stripe account becomes a suggested project,
 * mapped to it. Only sources that have no project yet. `nameFor` names the
 * project (sources with the same name share one); null skips the source.
 */
export async function suggestProjects(conn: Connection, candidates: readonly Source[], nameFor: (s: Source) => string | null = (s) => s.name): Promise<void> {
  for (const s of candidates) {
    if (s.projectId) continue;
    const name = nameFor(s);
    if (!name) continue;
    const [existing] = await db
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(and(eq(schema.project.workspaceId, conn.workspaceId), eq(schema.project.name, name)))
      .limit(1);
    let projectId = existing?.id;
    if (!projectId) {
      const [created] = await db
        .insert(schema.project)
        .values({ workspaceId: conn.workspaceId, name, startDate: new Date().toISOString().slice(0, 10) })
        .returning({ id: schema.project.id });
      projectId = created?.id;
    }
    if (projectId) {
      await db.update(schema.source).set({ projectId, updatedAt: new Date() }).where(eq(schema.source.id, s.id));
    }
  }
}

/** Points a source at a project and re-maps the entries that came through it or inherit from it. */
export async function mapSource(sourceId: string, projectId: string | null, workspaceId: string): Promise<void> {
  const [src] = await db
    .select()
    .from(schema.source)
    .where(and(eq(schema.source.id, sourceId), eq(schema.source.workspaceId, workspaceId)))
    .limit(1);
  if (!src) throw new Error("Source not found.");
  await db.update(schema.source).set({ projectId, updatedAt: new Date() }).where(eq(schema.source.id, sourceId));

  const all = (await sourcesForConnection(src.connectionId)).map((s) => (s.id === sourceId ? { ...s, projectId } : s));
  const affected = all.filter((s) => s.id === sourceId || (s.projectId === null && resolveParent(s, all)?.id === sourceId));
  // Entries in closed months keep the project they closed with.
  const [ws] = await db.select().from(schema.workspace).where(eq(schema.workspace.id, workspaceId)).limit(1);
  const locked = ws ? await lockedBefore(ws) : null;
  for (const s of affected) {
    const resolved = resolveProjectId(s, all);
    await db
      .update(schema.entry)
      .set({ projectId: resolved, updatedAt: new Date() })
      .where(
        and(
          eq(schema.entry.sourceId, s.id),
          eq(schema.entry.workspaceId, workspaceId),
          ws && locked ? sql`${effectiveAt(ws)} >= ${locked.toISOString()}::timestamptz` : undefined,
        ),
      );
    await db
      .update(schema.subscription)
      .set({ projectId: resolved, updatedAt: new Date() })
      .where(and(eq(schema.subscription.sourceId, s.id), eq(schema.subscription.workspaceId, workspaceId)));
  }
  await backdateProjectStarts(workspaceId);
}

function resolveParent(source: Source, all: readonly Source[]): Source | null {
  const parentKind = source.kind === "stripe_product" ? "stripe_account" : source.kind === "rc_app" ? "rc_project" : null;
  if (!parentKind) return null;
  return all.find((s) => s.connectionId === source.connectionId && s.kind === parentKind) ?? null;
}

export async function sourcesByIds(ids: readonly string[]): Promise<Source[]> {
  if (ids.length === 0) return [];
  return db.select().from(schema.source).where(inArray(schema.source.id, [...ids]));
}

/**
 * A project starts no later than its first entry or its first expense:
 * suggested projects are created the day they are suggested, before the
 * backfill brings their history, and money spent before the first sale (an ad
 * before launch) belongs in the split as a loss to carry, like on the cards.
 */
export async function backdateProjectStarts(workspaceId: string): Promise<void> {
  await db.execute(sql`
    UPDATE ${schema.project} AS p SET start_date = LEAST(p.start_date, f.first_day)
    FROM (
      SELECT project_id, MIN(day) AS first_day FROM (
        SELECT e.project_id, (e.occurred_at AT TIME ZONE w.timezone)::date AS day
        FROM ${schema.entry} e JOIN ${schema.workspace} w ON w.id = e.workspace_id
        WHERE e.workspace_id = ${workspaceId} AND e.project_id IS NOT NULL
        UNION ALL
        SELECT x.project_id, x.date::date AS day
        FROM ${schema.expense} x
        WHERE x.workspace_id = ${workspaceId} AND x.project_id IS NOT NULL
      ) AS firsts
      GROUP BY project_id
    ) AS f
    WHERE f.project_id = p.id AND p.start_date > f.first_day`);
}
