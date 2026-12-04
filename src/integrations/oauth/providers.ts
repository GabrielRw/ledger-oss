import { env } from "@/lib/env";
import { HttpError, requestJson } from "../http";

/**
 * The two providers' OAuth endpoints (checked against their docs, Oct 2026).
 *
 * Stripe: a Stripe App with `stripe_api_access_type: oauth`. Install link
 * `marketplace.stripe.com/oauth/v2/authorize`; the code is exchanged at
 * `api.stripe.com/v1/oauth/token` with the developer account's secret key.
 * Access tokens last an hour; refresh tokens a year and roll on every use.
 * The app's manifest lists read permissions only, so the token can't write.
 *
 * RevenueCat: a confidential client registered with RevenueCat. Authorize
 * at `api.revenuecat.com/oauth2/authorize` with PKCE (S256), exchange at
 * `/oauth2/token` with HTTP Basic client auth. Access tokens (atk_) last an
 * hour, refresh tokens (rtk_) 30 days; refreshing rotates both.
 */

export type OAuthProvider = "stripe" | "revenuecat";

export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  scope: string;
  /** Stripe: the account installed on. */
  subject: string | null;
  livemode: boolean;
};

export class OAuthError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`OAuth: ${code}`);
    this.name = "OAuthError";
    this.code = code;
  }
}

/** Read-only scopes only (SPEC.md → Security). Webhooks then need the URL and header pasted, as with keys. */
export const REVENUECAT_SCOPES = [
  "project_configuration:projects:read",
  "project_configuration:apps:read",
  "project_configuration:integrations:read",
  "customer_information:customers:read",
  "customer_information:subscriptions:read",
  "customer_information:purchases:read",
  "charts_metrics:overview:read",
] as const;

export function oauthConfigured(provider: OAuthProvider): boolean {
  return provider === "stripe" ? Boolean(env.oauth.stripe.clientId && env.oauth.stripe.secretKey) : Boolean(env.oauth.revenuecat.clientId && env.oauth.revenuecat.clientSecret);
}

export function redirectUri(provider: OAuthProvider): string {
  return `${env.appUrl.replace(/\/$/, "")}/api/oauth/${provider}/callback`;
}

/** Where RevenueCat's OAuth lives, beside its API (`…/v2` → `…/oauth2`), so the mocks follow the API base. */
function revenueCatOAuthBase(): string {
  return env.revenuecat.apiBase.replace(/\/v2$/, "") + "/oauth2";
}

function stripeTokenUrl(): string {
  return `${env.stripe.apiBase}/v1/oauth/token`;
}

export function authorizeUrl(provider: OAuthProvider, p: { state: string; codeChallenge?: string }): string {
  if (provider === "stripe") {
    const u = new URL(env.oauth.stripe.authorizeUrl);
    u.searchParams.set("client_id", env.oauth.stripe.clientId);
    u.searchParams.set("redirect_uri", redirectUri("stripe"));
    u.searchParams.set("state", p.state);
    return u.toString();
  }
  const u = new URL(`${revenueCatOAuthBase()}/authorize`);
  u.searchParams.set("client_id", env.oauth.revenuecat.clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri("revenuecat"));
  u.searchParams.set("scope", REVENUECAT_SCOPES.join(" "));
  u.searchParams.set("state", p.state);
  if (p.codeChallenge) {
    u.searchParams.set("code_challenge", p.codeChallenge);
    u.searchParams.set("code_challenge_method", "S256");
  }
  return u.toString();
}

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
const form = (params: Record<string, string>) => new URLSearchParams(params).toString();

type StripeTokenResponse = { access_token: string; refresh_token: string; stripe_user_id: string; livemode: boolean; scope?: string; expires_in?: number };
type RevenueCatTokenResponse = { access_token: string; refresh_token: string; expires_in?: number; scope?: string; token_type?: string };

async function post<T>(url: string, authorization: string, body: Record<string, string>): Promise<T> {
  try {
    return await requestJson<T>(url, {
      method: "POST",
      headers: { authorization, "content-type": "application/x-www-form-urlencoded" },
      body: form(body),
      retries: 1,
    });
  } catch (e) {
    if (e instanceof HttpError && e.status >= 400 && e.status < 500) {
      const code = (e.body as { error?: string } | null)?.error;
      throw new OAuthError(typeof code === "string" ? code : "invalid_grant");
    }
    throw e;
  }
}

function stripeTokens(r: StripeTokenResponse): TokenSet {
  if (!r.access_token || !r.refresh_token || !r.stripe_user_id) throw new OAuthError("invalid_response");
  return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: new Date(Date.now() + (r.expires_in ?? 3600) * 1000), scope: r.scope ?? "", subject: r.stripe_user_id, livemode: r.livemode !== false };
}

function revenueCatTokens(r: RevenueCatTokenResponse): TokenSet {
  if (!r.access_token || !r.refresh_token) throw new OAuthError("invalid_response");
  return { accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: new Date(Date.now() + (r.expires_in ?? 3600) * 1000), scope: r.scope ?? "", subject: null, livemode: true };
}

/** The authorization code → tokens. Codes are single use and last 5 minutes. */
export async function exchangeCode(provider: OAuthProvider, p: { code: string; codeVerifier?: string | null }): Promise<TokenSet> {
  if (provider === "stripe") {
    return stripeTokens(await post<StripeTokenResponse>(stripeTokenUrl(), basic(env.oauth.stripe.secretKey, ""), { grant_type: "authorization_code", code: p.code }));
  }
  const body: Record<string, string> = { grant_type: "authorization_code", code: p.code, redirect_uri: redirectUri("revenuecat") };
  if (p.codeVerifier) body.code_verifier = p.codeVerifier;
  return revenueCatTokens(await post<RevenueCatTokenResponse>(`${revenueCatOAuthBase()}/token`, basic(env.oauth.revenuecat.clientId, env.oauth.revenuecat.clientSecret), body));
}

/** A refresh token → a new pair. Both providers retire the old refresh token, so the new one must be stored at once. */
export async function refreshTokens(provider: OAuthProvider, refreshToken: string): Promise<TokenSet> {
  if (provider === "stripe") {
    return stripeTokens(await post<StripeTokenResponse>(stripeTokenUrl(), basic(env.oauth.stripe.secretKey, ""), { grant_type: "refresh_token", refresh_token: refreshToken }));
  }
  return revenueCatTokens(
    await post<RevenueCatTokenResponse>(`${revenueCatOAuthBase()}/token`, basic(env.oauth.revenuecat.clientId, env.oauth.revenuecat.clientSecret), { grant_type: "refresh_token", refresh_token: refreshToken }),
  );
}
