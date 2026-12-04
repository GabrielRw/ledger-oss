import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, schema } from "@/db";
import type { Membership, Workspace } from "@/db/schema";

export const WORKSPACE_COOKIE = "ledger_ws";

export type WorkspaceWithRole = Workspace & { role: Membership["role"] };

/** Every workspace the user belongs to, oldest first. */
export async function listWorkspaces(userId: string): Promise<WorkspaceWithRole[]> {
  const rows = await db
    .select({ workspace: schema.workspace, role: schema.membership.role })
    .from(schema.membership)
    .innerJoin(schema.workspace, eq(schema.membership.workspaceId, schema.workspace.id))
    .where(eq(schema.membership.userId, userId))
    .orderBy(schema.membership.createdAt);
  return rows.map((r) => ({ ...r.workspace, role: r.role }));
}

/**
 * The user's current workspace: the one named by the `ledger_ws` cookie when
 * they belong to it, else their first. Null when they have none (→ UF-01).
 */
export async function getCurrentWorkspace(userId: string): Promise<WorkspaceWithRole | null> {
  const all = await listWorkspaces(userId);
  if (all.length === 0) return null;
  const wanted = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  return all.find((w) => w.id === wanted) ?? all[0] ?? null;
}

/** Membership check used by every workspace-scoped query. */
export async function requireMembership(userId: string, workspaceId: string): Promise<Membership> {
  const [row] = await db
    .select()
    .from(schema.membership)
    .where(and(eq(schema.membership.userId, userId), eq(schema.membership.workspaceId, workspaceId)))
    .limit(1);
  if (!row) throw new Error("Not a member of this workspace.");
  return row;
}

export const SUPPORTED_CURRENCIES: readonly string[] = Intl.supportedValuesOf("currency");
export const SUPPORTED_TIMEZONES: readonly string[] = Intl.supportedValuesOf("timeZone");

/** Common ones first; the rest alphabetically. */
export const CURRENCY_CHOICES: readonly string[] = [
  ...["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "JPY"],
  ...SUPPORTED_CURRENCIES.filter((c) => !["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "JPY"].includes(c)),
];
