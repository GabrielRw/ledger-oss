/**
 * PRJ-6 — no sale counted twice. RevenueCat also reports sales made through
 * Stripe (store STRIPE) and Web Billing (store RC_BILLING, which settles
 * through Stripe too). When the Stripe account behind them is connected, the
 * Stripe balance transaction is the ledger entry and RevenueCat's copy is
 * dropped — unless the project says its Stripe sales come from RevenueCat.
 */

export type DedupeInput = {
  /** Provider of the connection the event arrived through. */
  provider: "stripe" | "revenuecat";
  /** RevenueCat store of the event, upper case. */
  store: string | null | undefined;
  /** The project's `stripeSalesFrom` setting, when the event maps to a project. */
  stripeSalesFrom: "stripe" | "revenuecat" | null;
  /** Account ids of the workspace's Stripe connections (`acct_…`, or `stripe_<hash>` when the key cannot read the account). */
  stripeAccounts: readonly string[];
  /** `stripe_account_id` of the RevenueCat app the event belongs to, when known. */
  linkedStripeAccount: string | null | undefined;
};

const STRIPE_STORES = new Set(["STRIPE", "RC_BILLING"]);

/** Pure decision: should this RevenueCat event be dropped as a duplicate of a Stripe entry? */
export function dropsDuplicate(input: DedupeInput): boolean {
  if (input.provider !== "revenuecat") return false;
  if (!input.store || !STRIPE_STORES.has(input.store)) return false;
  if (input.stripeSalesFrom === "revenuecat") return false;
  if (input.stripeAccounts.length === 0) return false;
  // When the app names its Stripe account and ours are known by id, drop only for that account.
  const known = input.stripeAccounts.filter((a) => !a.startsWith("stripe_"));
  if (input.linkedStripeAccount && known.length > 0) return known.includes(input.linkedStripeAccount);
  return true;
}
