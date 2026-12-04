import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { parseMonth, type MonthKey } from "@/engine";
import { audit } from "@/lib/audit";
import { decrypt, encrypt } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * Statement links (UF-30): a read-only page for one partner and one month,
 * for partners who never sign in. The token is the key: looked up by hash,
 * kept encrypted so Copy can show it again.
 */

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export function statementUrl(token: string): string {
  return `${env.appUrl}/s/${token}`;
}

export async function statementLink(workspace: Workspace, actorUserId: string | null, partnerId: string, month: MonthKey): Promise<string> {
  parseMonth(month);
  const [partner] = await db
    .select({ id: schema.partner.id })
    .from(schema.partner)
    .where(and(eq(schema.partner.id, partnerId), eq(schema.partner.workspaceId, workspace.id)))
    .limit(1);
  if (!partner) throw new Error("No such partner.");
  const [existing] = await db
    .select()
    .from(schema.statementLink)
    .where(and(eq(schema.statementLink.partnerId, partnerId), eq(schema.statementLink.month, month), isNull(schema.statementLink.revokedAt)))
    .limit(1);
  if (existing) return statementUrl(decrypt(existing.tokenEnc, env.encryptionKey));
  const token = randomBytes(24).toString("base64url");
  await db
    .insert(schema.statementLink)
    .values({ workspaceId: workspace.id, partnerId, month, tokenHash: hash(token), tokenEnc: encrypt(token, env.encryptionKey) })
    .onConflictDoUpdate({
      target: [schema.statementLink.partnerId, schema.statementLink.month],
      set: { tokenHash: hash(token), tokenEnc: encrypt(token, env.encryptionKey), revokedAt: null, createdAt: new Date() },
    });
  await audit(workspace.id, actorUserId, "statement.link", `partner:${partnerId}`, { after: { month } });
  return statementUrl(token);
}

/** The partner and month a token opens, with its workspace. Null when unknown or revoked. */
export async function openStatementLink(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db
    .select({ link: schema.statementLink, workspace: schema.workspace })
    .from(schema.statementLink)
    .innerJoin(schema.workspace, eq(schema.statementLink.workspaceId, schema.workspace.id))
    .where(and(eq(schema.statementLink.tokenHash, hash(token)), isNull(schema.statementLink.revokedAt)))
    .limit(1);
  return row ?? null;
}
