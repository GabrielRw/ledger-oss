import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Session } from "./auth";
import { env } from "./env";
import { localeForEmail, magicLinkMail, sendMail } from "./mail";

/**
 * Step-up sign-in (SPEC.md → Security: "Re-auth before disconnecting,
 * reopening a month, or deleting data"). The owner gets a one-time link by
 * email; following it in the same browser lets this session act for ten
 * minutes. With a passkey the same step happens on the spot: a passkey
 * sign-in starts a session that may act for ten minutes (lib/auth).
 */

const LINK_MINUTES = 15;
const ELEVATED_MINUTES = 10;
/** Better Auth's freshAge: adding a passkey needs a session signed in within a day. */
export const FRESH_SECONDS = 60 * 60 * 24;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A path inside the app, never another origin. */
export function safeReturn(path: string): string {
  return path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") ? path : "/";
}

/** A session from a sign-in within the last day, which Better Auth lets add a passkey. */
export function isFresh(session: Session, now = new Date()): boolean {
  return now.getTime() - new Date(session.session.createdAt).getTime() < FRESH_SECONDS * 1000;
}

export async function isElevated(session: Session, now = new Date()): Promise<boolean> {
  const [row] = await db
    .select({ id: schema.reauth.id })
    .from(schema.reauth)
    .where(and(eq(schema.reauth.sessionId, session.session.id), isNotNull(schema.reauth.usedAt), gt(schema.reauth.elevatedUntil, now)))
    .limit(1);
  return Boolean(row);
}

export async function sendReauthLink(session: Session, returnTo: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(schema.reauth).values({
    userId: session.user.id,
    sessionId: session.session.id,
    tokenHash: hash(token),
    returnTo: safeReturn(returnTo),
    expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
  });
  await sendMail(magicLinkMail(session.user.email, `${env.appUrl}/api/reauth?token=${token}`, await localeForEmail(session.user.email)));
}

/** The link's landing: same user, same session, unused, in time. Returns where to go back to, or null. */
export async function redeemReauthLink(session: Session, token: string, now = new Date()): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const [row] = await db
    .update(schema.reauth)
    .set({ usedAt: now, elevatedUntil: new Date(now.getTime() + ELEVATED_MINUTES * 60_000) })
    .where(
      and(
        eq(schema.reauth.tokenHash, hash(token)),
        eq(schema.reauth.userId, session.user.id),
        eq(schema.reauth.sessionId, session.session.id),
        isNull(schema.reauth.usedAt),
        gt(schema.reauth.expiresAt, now),
      ),
    )
    .returning({ returnTo: schema.reauth.returnTo });
  return row ? safeReturn(row.returnTo) : null;
}

/** A passkey sign-in: the new session may act for ten minutes, as after a re-auth link. */
export async function elevateSession(userId: string, sessionId: string, now = new Date()): Promise<void> {
  await db.insert(schema.reauth).values({
    userId,
    sessionId,
    tokenHash: hash(randomBytes(32).toString("base64url")),
    returnTo: "/",
    expiresAt: now,
    usedAt: now,
    elevatedUntil: new Date(now.getTime() + ELEVATED_MINUTES * 60_000),
  });
}

/** Whether this person can do the step-up with a passkey instead of the emailed link. */
export async function hasPasskey(userId: string): Promise<boolean> {
  const [row] = await db.select({ id: schema.passkey.id }).from(schema.passkey).where(eq(schema.passkey.userId, userId)).limit(1);
  return Boolean(row);
}
