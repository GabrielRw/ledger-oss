import { describe, expect, it } from "vitest";
import { dropsDuplicate, type DedupeInput } from "./dedupe";

/** PRJ-6: no sale counted twice when RevenueCat and Stripe both report it. */

const base: DedupeInput = { provider: "revenuecat", store: "STRIPE", stripeSalesFrom: null, stripeAccounts: ["acct_1"], linkedStripeAccount: null };

describe("dropsDuplicate", () => {
  it("drops RevenueCat's copy of a Stripe or Web Billing sale when a Stripe account is connected", () => {
    expect(dropsDuplicate(base)).toBe(true);
    expect(dropsDuplicate({ ...base, store: "RC_BILLING" })).toBe(true);
  });

  it("keeps it when no Stripe connection exists", () => {
    expect(dropsDuplicate({ ...base, stripeAccounts: [] })).toBe(false);
  });

  it("keeps store sales, which Stripe never sees", () => {
    for (const store of ["APP_STORE", "PLAY_STORE", "MAC_APP_STORE", "AMAZON", "PADDLE", "PROMOTIONAL", null, undefined]) {
      expect(dropsDuplicate({ ...base, store })).toBe(false);
    }
  });

  it("never drops Stripe's own entries", () => {
    expect(dropsDuplicate({ ...base, provider: "stripe" })).toBe(false);
  });

  it("keeps it when the project takes its Stripe sales from RevenueCat", () => {
    expect(dropsDuplicate({ ...base, stripeSalesFrom: "revenuecat" })).toBe(false);
    expect(dropsDuplicate({ ...base, stripeSalesFrom: "stripe" })).toBe(true);
  });

  it("with a known account behind the app, drops only when that account is connected", () => {
    expect(dropsDuplicate({ ...base, linkedStripeAccount: "acct_1" })).toBe(true);
    expect(dropsDuplicate({ ...base, linkedStripeAccount: "acct_other" })).toBe(false);
    expect(dropsDuplicate({ ...base, stripeAccounts: ["acct_1", "acct_2"], linkedStripeAccount: "acct_2" })).toBe(true);
  });

  it("falls back to dropping when our Stripe connection could not read its account id", () => {
    expect(dropsDuplicate({ ...base, stripeAccounts: ["stripe_3f9a"], linkedStripeAccount: "acct_other" })).toBe(true);
    expect(dropsDuplicate({ ...base, stripeAccounts: ["stripe_3f9a", "acct_1"], linkedStripeAccount: "acct_other" })).toBe(false);
  });
});
