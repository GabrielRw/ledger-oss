import { and, eq, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/db";
import type { OauthGrant } from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { HttpError } from "../http";
import { codeChallenge, hashState, randomToken } from "./pkce";
import { authorizeUrl, OAuthError, refreshTokens, type OAuthProvider, type TokenSet } from "./providers";

/**
 * OAuth state and grants, stored. A sign-in starts with a single-use state
 * (and a PKCE verifier for RevenueCat) tied to the owner's session; it ends
 * with a grant whose tokens are encrypted like keys and refreshed here, under
 * a row lock, so two jobs never spend the same refresh token.
 */

const STATE_TTL_MS = 10 * 60_000;
/** Refresh a little before the hour is up. */
const EARLY_MS = 2 * 60_000;

/** UF-02 / UF-04 step one: where to send the owner, with a fresh state. */
export async function beginOAuth(workspaceId: string, userId: string, provider: OAuthProvider, connectionId: string | null = null): Promise<string> {
  const state = randomToken();
  const verifier = provider === "revenuecat" ? randomToken(48) : null;
  await db.delete(schema.oauthState).where(lt(schema.oauthState.expiresAt, new Date()));
  await db.insert(schema.oauthState).values({
    stateHash: hashState(state),
    workspaceId,
    userId,
    provider,
    codeVerifierEnc: verifier ? encrypt(verifier, env.encryptionKey) : null,
    connectionId,
    expiresAt: new Date(Date.now() + STATE_TTL_MS),
  });
  return authorizeUrl(provider, { state, ...(verifier ? { codeChallenge: codeChallenge(verifier) } : {}) });
}

export type PendingSignIn = { workspaceId: string; provider: OAuthProvider; codeVerifier: string | null; connectionId: string | null };

/** The callback's state: known, unexpired, the same user and provider. Consumed either way. */
export async function takeState(state: string, userId: string, provider: OAuthProvider): Promise<PendingSignIn> {
  const [row] = await db.delete(schema.oauthState).where(eq(schema.oauthState.stateHash, hashState(state))).returning();
  if (!row || row.expiresAt < new Date() || row.userId !== userId || row.provider !== provider) throw new OAuthError("state");
  return {
    workspaceId: row.workspaceId,
    provider: row.provider,
    codeVerifier: row.codeVerifierEnc ? decrypt(row.codeVerifierEnc, env.encryptionKey) : null,
    connectionId: row.connectionId,
  };
}

export async function createGrant(workspaceId: string, userId: string, provider: OAuthProvider, t: TokenSet): Promise<OauthGrant> {
  const [g] = await db
    .insert(schema.oauthGrant)
    .values({
      workspaceId,
      provider,
      subject: t.subject,
      scope: t.scope,
      accessTokenEnc: encrypt(t.accessToken, env.encryptionKey),
      refreshTokenEnc: encrypt(t.refreshToken, env.encryptionKey),
      accessExpiresAt: t.expiresAt,
      livemode: t.livemode,
      createdBy: userId,
    })
    .returning();
  if (!g) throw new Error("Grant was not created.");
  return g;
}

export async function getGrant(grantId: string, workspaceId: string): Promise<OauthGrant | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(grantId)) return null;
  const [g] = await db
    .select()
    .from(schema.oauthGrant)
    .where(and(eq(schema.oauthGrant.id, grantId), eq(schema.oauthGrant.workspaceId, workspaceId), isNull(schema.oauthGrant.revokedAt)))
    .limit(1);
  return g ?? null;
}

/** A provider refused the refresh: the owner has to connect again. Looks like a rejected key to the jobs (401). */
async function expire(grant: OauthGrant): Promise<never> {
  await revokeGrant(grant.id);
  await db
    .update(schema.connection)
    .set({ status: "expired", statusMessage: "Authorization expired.", updatedAt: new Date() })
    .where(eq(schema.connection.grantId, grant.id));
  throw new HttpError(401, { error: "invalid_grant" }, `oauth:${grant.provider}`);
}

/** A live access token for the grant, refreshing it (and storing the new pair) when it's about to run out. */
export async function grantAccessToken(grantId: string): Promise<string> {
  const [cached] = await db.select().from(schema.oauthGrant).where(eq(schema.oauthGrant.id, grantId)).limit(1);
  if (!cached || cached.revokedAt) throw new HttpError(401, { error: "revoked" }, "oauth");
  if (cached.accessExpiresAt.getTime() - Date.now() > EARLY_MS) return decrypt(cached.accessTokenEnc, env.encryptionKey);

  let refused: OauthGrant | null = null;
  const token = await db.transaction(async (tx) => {
    const [g] = await tx.select().from(schema.oauthGrant).where(eq(schema.oauthGrant.id, grantId)).for("update");
    if (!g || g.revokedAt) return null;
    // Someone else refreshed while we waited for the lock.
    if (g.accessExpiresAt.getTime() - Date.now() > EARLY_MS) return decrypt(g.accessTokenEnc, env.encryptionKey);
    let t: TokenSet;
    try {
      t = await refreshTokens(g.provider, decrypt(g.refreshTokenEnc, env.encryptionKey));
    } catch (e) {
      if (e instanceof OAuthError) {
        refused = g;
        return null;
      }
      throw e;
    }
    await tx
      .update(schema.oauthGrant)
      .set({ accessTokenEnc: encrypt(t.accessToken, env.encryptionKey), refreshTokenEnc: encrypt(t.refreshToken, env.encryptionKey), accessExpiresAt: t.expiresAt, scope: t.scope || g.scope, updatedAt: new Date() })
      .where(eq(schema.oauthGrant.id, g.id));
    return t.accessToken;
  });
  if (refused) await expire(refused);
  if (token === null) throw new HttpError(401, { error: "revoked" }, "oauth");
  return token;
}

/** Forget the tokens (disconnect, workspace deletion). The provider's own list keeps the install until the owner removes it there. */
export async function revokeGrant(grantId: string): Promise<void> {
  await db
    .update(schema.oauthGrant)
    .set({ accessTokenEnc: "", refreshTokenEnc: "", revokedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(schema.oauthGrant.id, grantId), isNull(schema.oauthGrant.revokedAt)));
}
