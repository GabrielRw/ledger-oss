import { db, schema } from "@/db";

/**
 * Audit log (SPEC.md → Security): rule changes, closes, reopens, payouts,
 * connections, expenses. `before` and `after` hold the fields that changed.
 */
export async function audit(
  workspaceId: string,
  actorUserId: string | null,
  action: string,
  target: string,
  change: { before?: Record<string, unknown> | null; after?: Record<string, unknown> | null } = {},
): Promise<void> {
  await db.insert(schema.auditLog).values({
    workspaceId,
    actorUserId,
    action,
    target,
    before: change.before ? jsonSafe(change.before) : null,
    after: change.after ? jsonSafe(change.after) : null,
  });
}

/** bigint and Date → strings, so amounts survive the jsonb column exactly. */
export function jsonSafe(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v))) as Record<string, unknown>;
}
