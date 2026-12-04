import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection, Entry, Project, Source, SyncRun } from "@/db/schema";
import { isLive } from "@/integrations/live";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";

/** Read-side queries, every one scoped by workspace. */

export type EntryFilters = {
  status?: "succeeded" | "refunded" | "disputed" | "all";
  projectId?: string | "unmapped";
  connectionId?: string;
  from?: Date;
  /** Exclusive: the instant after the last day (`rangeInstants`). */
  to?: Date;
  limit?: number;
};

export type EntryRow = Entry & { projectName: string | null; provider: Connection["provider"]; connectionLabel: string };

export async function listEntries(workspaceId: string, f: EntryFilters = {}): Promise<EntryRow[]> {
  const where = [eq(schema.entry.workspaceId, workspaceId)];
  if (f.status && f.status !== "all") where.push(eq(schema.entry.status, f.status));
  if (f.projectId === "unmapped") where.push(isNull(schema.entry.projectId));
  else if (f.projectId) where.push(eq(schema.entry.projectId, f.projectId));
  if (f.connectionId) where.push(eq(schema.entry.connectionId, f.connectionId));
  if (f.from) where.push(gte(schema.entry.occurredAt, f.from));
  if (f.to) where.push(lt(schema.entry.occurredAt, f.to));
  const rows = await db
    .select({
      entry: schema.entry,
      projectName: schema.project.name,
      provider: schema.connection.provider,
      connectionLabel: schema.connection.label,
    })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .innerJoin(schema.connection, eq(schema.entry.connectionId, schema.connection.id))
    .where(and(...where))
    .orderBy(desc(schema.entry.occurredAt), desc(schema.entry.createdAt))
    .limit(f.limit ?? 200);
  return rows.map((r) => ({ ...r.entry, projectName: r.projectName, provider: r.provider, connectionLabel: r.connectionLabel }));
}

export async function getEntry(workspaceId: string, id: string): Promise<EntryRow | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db
    .select({ entry: schema.entry, projectName: schema.project.name, provider: schema.connection.provider, connectionLabel: schema.connection.label })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .innerJoin(schema.connection, eq(schema.entry.connectionId, schema.connection.id))
    .where(and(eq(schema.entry.workspaceId, workspaceId), eq(schema.entry.id, id)))
    .limit(1);
  return row ? { ...row.entry, projectName: row.projectName, provider: row.provider, connectionLabel: row.connectionLabel } : null;
}

export async function countUnmapped(workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(schema.entry)
    .where(and(eq(schema.entry.workspaceId, workspaceId), isNull(schema.entry.projectId)));
  return Number(row?.n ?? 0);
}

export async function listProjects(workspaceId: string): Promise<Project[]> {
  return db
    .select()
    .from(schema.project)
    .where(and(eq(schema.project.workspaceId, workspaceId), isNull(schema.project.archivedAt)))
    .orderBy(schema.project.name);
}

/** Archived projects too: their months still count for splits and what partners are owed. */
export async function allProjects(workspaceId: string): Promise<Project[]> {
  return db.select().from(schema.project).where(eq(schema.project.workspaceId, workspaceId)).orderBy(schema.project.name);
}

/** A connection as pages see it: never its key, token or webhook secrets, not even encrypted. */
export type ConnectionRow = Omit<Connection, "tokenEnc" | "webhookSecretEnc" | "webhookAuthEnc"> & {
  /** It still reaches the provider (a key or an OAuth grant). */
  live: boolean;
  hasWebhookSecret: boolean;
  sources: Source[];
  lastRun: SyncRun | null;
};

export async function listConnections(workspaceId: string): Promise<ConnectionRow[]> {
  const rows = await db.select().from(schema.connection).where(eq(schema.connection.workspaceId, workspaceId)).orderBy(schema.connection.createdAt);
  if (rows.length === 0) return [];
  const conns = rows.map(({ tokenEnc, webhookSecretEnc, webhookAuthEnc, ...rest }) => {
    void webhookAuthEnc; // read with webhookHeader(), on the server, for the one connection shown
    return { ...rest, live: isLive({ tokenEnc, grantId: rest.grantId }), hasWebhookSecret: webhookSecretEnc !== null };
  });
  const ids = conns.map((c) => c.id);
  const sources = await db.select().from(schema.source).where(inArray(schema.source.connectionId, ids)).orderBy(schema.source.kind, schema.source.name);
  const runs = await db
    .select()
    .from(schema.syncRun)
    .where(inArray(schema.syncRun.connectionId, ids))
    .orderBy(desc(schema.syncRun.createdAt));
  return conns.map((c) => ({
    ...c,
    sources: sources.filter((s) => s.connectionId === c.id),
    lastRun: runs.find((r) => r.connectionId === c.id) ?? null,
  }));
}

/** Net in base currency per project for [from, to); projects without entries get 0. */
export async function netByProject(workspaceId: string, from: Date, to: Date): Promise<Map<string | null, bigint>> {
  const rows = await db
    .select({ projectId: schema.entry.projectId, net: sql<string>`coalesce(sum(${schema.entry.netBase}), 0)` })
    .from(schema.entry)
    .where(and(eq(schema.entry.workspaceId, workspaceId), gte(schema.entry.occurredAt, from), lt(schema.entry.occurredAt, to)))
    .groupBy(schema.entry.projectId);
  return new Map(rows.map((r) => [r.projectId, BigInt(r.net)]));
}

/** The Authorization header RevenueCat must send for a connection: the owner pastes it into RevenueCat (UF-04, UF-05). */
export async function webhookHeader(connectionId: string, workspaceId: string): Promise<string | null> {
  const [row] = await db
    .select({ enc: schema.connection.webhookAuthEnc })
    .from(schema.connection)
    .where(and(eq(schema.connection.id, connectionId), eq(schema.connection.workspaceId, workspaceId)))
    .limit(1);
  return row?.enc ? decrypt(row.enc, env.encryptionKey) : null;
}
