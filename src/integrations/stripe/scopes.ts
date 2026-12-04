import { createHash } from "node:crypto";
import { HttpError } from "../http";
import { isAuthError, isPermissionError, StripeClient } from "./client";
import type { StripeAccount } from "./types";

/** SPEC.md → Integrations → Stripe → Key: the read scopes a restricted key needs. */
export const REQUIRED_SCOPES = [
  { resource: "Balance", path: "/balance" },
  { resource: "Balance transactions", path: "/balance_transactions", params: { limit: 1 } },
  { resource: "Charges", path: "/charges", params: { limit: 1 } },
  { resource: "Refunds", path: "/refunds", params: { limit: 1 } },
  { resource: "Disputes", path: "/disputes", params: { limit: 1 } },
  { resource: "Payouts", path: "/payouts", params: { limit: 1 } },
  { resource: "Customers", path: "/customers", params: { limit: 1 } },
  { resource: "Subscriptions", path: "/subscriptions", params: { limit: 1, status: "all" } },
  { resource: "Products", path: "/products", params: { limit: 1 } },
  { resource: "Prices", path: "/prices", params: { limit: 1 } },
  { resource: "Invoices", path: "/invoices", params: { limit: 1 } },
] as const;

export type ScopeResult = { resource: string; ok: boolean };

export type KeyCheck =
  | { ok: true; accountId: string; accountName: string; livemode: boolean; scopes: ScopeResult[] }
  | { ok: false; reason: "invalid_key" | "missing_scopes" | "unreachable"; scopes: ScopeResult[]; livemode: boolean };

export function keyLooksLive(key: string): boolean {
  return /^(rk|sk)_live_/.test(key);
}

/** Calls each resource once with the key and reports which ones it may read. */
export async function checkStripeKey(key: string, apiBase?: string): Promise<KeyCheck> {
  const client = new StripeClient(key, apiBase ? { apiBase } : {});
  return checkStripeAccess(client, keyLooksLive(key), `stripe_${createHash("sha256").update(key).digest("hex").slice(0, 16)}`);
}

/**
 * The same check for any credential: a key, or a Stripe App's OAuth token
 * (its manifest's permissions decide what it may read). `fallbackId` names
 * the account when `/v1/account` isn't readable.
 */
export async function checkStripeAccess(client: StripeClient, livemode: boolean, fallbackId: string): Promise<KeyCheck> {
  const scopes: ScopeResult[] = [];
  for (const scope of REQUIRED_SCOPES) {
    try {
      await client.get(scope.path, "params" in scope ? scope.params : {});
      scopes.push({ resource: scope.resource, ok: true });
    } catch (e) {
      if (isAuthError(e)) return { ok: false, reason: "invalid_key", scopes, livemode };
      if (isPermissionError(e)) {
        scopes.push({ resource: scope.resource, ok: false });
        continue;
      }
      if (e instanceof HttpError) {
        scopes.push({ resource: scope.resource, ok: false });
        continue;
      }
      return { ok: false, reason: "unreachable", scopes, livemode };
    }
  }
  if (scopes.some((s) => !s.ok)) return { ok: false, reason: "missing_scopes", scopes, livemode };

  // Account details are optional for a restricted key; fall back to a stable fingerprint.
  let accountId = fallbackId;
  let accountName = "Stripe";
  try {
    const account = await client.get<StripeAccount>("/account");
    accountId = account.id;
    accountName = account.settings?.dashboard?.display_name || account.business_profile?.name || accountName;
  } catch {
    // Not granted; fine.
  }
  return { ok: true, accountId, accountName, livemode, scopes };
}
