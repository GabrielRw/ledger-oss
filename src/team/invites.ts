import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Invite, Workspace } from "@/db/schema";
import { audit } from "@/lib/audit";
import { APP_NAME } from "@/lib/copy";
import { env } from "@/lib/env";
import { inviteText, sendMail } from "@/lib/mail";

/**
 * Invitations (UF-32): the owner invites a partner, to read their projects,
 * or an accountant, to read everything and export. The link goes to the
 * address; whoever signs in with that address and opens it joins.
 */

export class InviteError extends Error {}

const TTL_MS = 7 * 24 * 3_600_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export type InviteInput = { email: string; role: "cofounder" | "accountant"; partnerId: string | null };

export function inviteUrl(token: string): string {
  return `${env.appUrl.replace(/\/$/, "")}/invite/${token}`;
}

/** A new invite (earlier unused ones for the same address and partner stop working), by email. */
export async function createInvite(workspace: Workspace, actorUserId: string, input: InviteInput): Promise<string> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 200) throw new InviteError("email");
  if (input.role === "cofounder") {
    if (!input.partnerId) throw new InviteError("partner");
    const [p] = await db
      .select({ id: schema.partner.id })
      .from(schema.partner)
      .where(and(eq(schema.partner.id, input.partnerId), eq(schema.partner.workspaceId, workspace.id), isNull(schema.partner.archivedAt)))
      .limit(1);
    if (!p) throw new InviteError("partner");
  }
  const token = randomBytes(32).toString("base64url");
  await db.transaction(async (tx) => {
    await tx
      .update(schema.invite)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.invite.workspaceId, workspace.id), eq(schema.invite.email, email), isNull(schema.invite.acceptedAt), isNull(schema.invite.revokedAt)));
    await tx.insert(schema.invite).values({
      workspaceId: workspace.id,
      role: input.role,
      partnerId: input.role === "cofounder" ? input.partnerId : null,
      email,
      tokenHash: hash(token),
      invitedBy: actorUserId,
      expiresAt: new Date(Date.now() + TTL_MS),
    });
  });
  await sendMail({
    to: email,
    subject: `${workspace.name} · ${APP_NAME}`,
    text: inviteText(workspace.name, APP_NAME, inviteUrl(token), workspace.locale),
  });
  await audit(workspace.id, actorUserId, "invite.create", `invite:${email}`, { after: { email, role: input.role, partnerId: input.partnerId } });
  return token;
}

export type OpenInvite = Invite & { workspaceName: string };

/** The invite behind a link, while it still works. */
export async function findInvite(token: string): Promise<OpenInvite | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .select({ invite: schema.invite, workspaceName: schema.workspace.name })
    .from(schema.invite)
    .innerJoin(schema.workspace, eq(schema.invite.workspaceId, schema.workspace.id))
    .where(and(eq(schema.invite.tokenHash, hash(token)), isNull(schema.invite.acceptedAt), isNull(schema.invite.revokedAt), gt(schema.invite.expiresAt, new Date())))
    .limit(1);
  return row ? { ...row.invite, workspaceName: row.workspaceName } : null;
}

/**
 * UF-32 accepted: the signed-in user joins with the invite's role. A partner's
 * record is linked to them, which is what scopes their view. An owner who
 * opens an invite to their own workspace stays owner.
 */
export async function acceptInvite(token: string, user: { id: string; email: string }): Promise<string> {
  const inv = await findInvite(token);
  if (!inv) throw new InviteError("invalid");
  if (inv.email !== user.email.trim().toLowerCase()) throw new InviteError("email");
  await db.transaction(async (tx) => {
    const [member] = await tx
      .select()
      .from(schema.membership)
      .where(and(eq(schema.membership.workspaceId, inv.workspaceId), eq(schema.membership.userId, user.id)))
      .limit(1);
    if (!member) await tx.insert(schema.membership).values({ workspaceId: inv.workspaceId, userId: user.id, role: inv.role });
    else if (member.role !== "owner" && member.role !== inv.role) await tx.update(schema.membership).set({ role: inv.role }).where(eq(schema.membership.id, member.id));
    if (inv.role === "cofounder" && inv.partnerId && member?.role !== "owner") {
      await tx.update(schema.partner).set({ userId: user.id, updatedAt: new Date() }).where(and(eq(schema.partner.id, inv.partnerId), eq(schema.partner.workspaceId, inv.workspaceId)));
    }
    await tx.update(schema.invite).set({ acceptedAt: new Date(), acceptedBy: user.id }).where(eq(schema.invite.id, inv.id));
  });
  await audit(inv.workspaceId, user.id, "invite.accept", `invite:${inv.email}`, { after: { role: inv.role, partnerId: inv.partnerId } });
  return inv.workspaceId;
}

export type Member = { userId: string; email: string; role: "owner" | "cofounder" | "accountant"; partnerId: string | null };

/** Who has access, and the invites still waiting (Settings → Partners and Data). */
export async function teamOf(workspaceId: string): Promise<{ members: Member[]; pending: Invite[] }> {
  const [members, partners, pending] = await Promise.all([
    db
      .select({ userId: schema.membership.userId, email: schema.user.email, role: schema.membership.role })
      .from(schema.membership)
      .innerJoin(schema.user, eq(schema.membership.userId, schema.user.id))
      .where(eq(schema.membership.workspaceId, workspaceId)),
    db.select({ id: schema.partner.id, userId: schema.partner.userId }).from(schema.partner).where(eq(schema.partner.workspaceId, workspaceId)),
    db
      .select()
      .from(schema.invite)
      .where(and(eq(schema.invite.workspaceId, workspaceId), isNull(schema.invite.acceptedAt), isNull(schema.invite.revokedAt), gt(schema.invite.expiresAt, new Date()))),
  ]);
  return {
    members: members.map((m) => ({ ...m, partnerId: partners.find((p) => p.userId === m.userId)?.id ?? null })),
    pending,
  };
}

/** Disconnect: a partner or an accountant loses access (their history stays). Never the owner. */
export async function removeAccess(workspace: Workspace, actorUserId: string, userId: string): Promise<void> {
  const [member] = await db
    .select()
    .from(schema.membership)
    .where(and(eq(schema.membership.workspaceId, workspace.id), eq(schema.membership.userId, userId)))
    .limit(1);
  if (!member || member.role === "owner") throw new InviteError("owner");
  await db.transaction(async (tx) => {
    await tx.delete(schema.membership).where(eq(schema.membership.id, member.id));
    await tx.update(schema.partner).set({ userId: null, updatedAt: new Date() }).where(and(eq(schema.partner.workspaceId, workspace.id), eq(schema.partner.userId, userId)));
  });
  await audit(workspace.id, actorUserId, "access.remove", `user:${userId}`, { before: { role: member.role } });
}

/** An invite not used yet, withdrawn. */
export async function revokeInvite(workspace: Workspace, actorUserId: string, inviteId: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(inviteId)) return;
  await db
    .update(schema.invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.invite.id, inviteId), eq(schema.invite.workspaceId, workspace.id), isNull(schema.invite.acceptedAt)));
  await audit(workspace.id, actorUserId, "invite.revoke", `invite:${inviteId}`);
}
