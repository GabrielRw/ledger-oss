import { describe, expect, it } from "vitest";
import { balanceTransactionToEntry, invoiceFacts, subscriptionToDraft, type InvoiceFacts, type StripeMapContext } from "./map";
import type { StripeBalanceTransaction, StripeCharge, StripeDispute, StripeInvoice, StripePrice, StripeRefund, StripeSubscription } from "./types";

/** Balance transactions → ledger entries (SPEC.md → Integrations → Stripe). */

const T0 = 1_760_000_000; // a fixed unix second

function charge(over: Partial<StripeCharge> = {}): StripeCharge {
  return {
    object: "charge",
    id: "ch_1",
    amount: 2900,
    amount_captured: 2900,
    amount_refunded: 0,
    balance_transaction: "txn_1",
    created: T0,
    currency: "usd",
    customer: "cus_a",
    description: "Subscription creation",
    disputed: false,
    livemode: true,
    metadata: {},
    payment_intent: "pi_1",
    paid: true,
    refunded: false,
    status: "succeeded",
    receipt_email: null,
    ...over,
  };
}

function txn(over: Partial<StripeBalanceTransaction> = {}): StripeBalanceTransaction {
  return {
    object: "balance_transaction",
    id: "txn_1",
    amount: 2900,
    available_on: T0 + 2 * 86400,
    created: T0,
    currency: "usd",
    description: null,
    exchange_rate: null,
    fee: 114,
    fee_details: [],
    net: 2786,
    reporting_category: "charge",
    source: charge(),
    status: "available",
    type: "charge",
    ...over,
  };
}

const ctx: StripeMapContext = {
  accountId: "acct_1",
  accountName: "Studio Stripe",
  productNames: new Map([["prod_saas", "Ledger SaaS"]]),
  invoicesByPaymentIntent: new Map<string, InvoiceFacts>([
    ["pi_1", { invoiceId: "in_1", billingReason: "subscription_create", tax: 0, currency: "usd", subscription: "sub_1", productId: "prod_saas" }],
    ["pi_2", { invoiceId: "in_2", billingReason: "subscription_cycle", tax: 480, currency: "usd", subscription: "sub_1", productId: "prod_saas" }],
    ["pi_eur", { invoiceId: "in_3", billingReason: "manual", tax: 100, currency: "eur", subscription: null, productId: null }],
  ]),
};

describe("charges", () => {
  it("a first invoice payment is a sale: gross, fee, net = gross − fee − tax, mapped to the product", () => {
    const e = balanceTransactionToEntry(txn(), ctx);
    expect(e).toMatchObject({
      externalId: "txn_1",
      relatedExternalId: "ch_1",
      type: "sale",
      status: "succeeded",
      currency: "USD",
      gross: 2900n,
      fee: 114n,
      tax: 0n,
      net: 2786n,
      customer: "cus_a",
      productId: "prod_saas",
      store: "STRIPE",
      environment: "PRODUCTION",
      livemode: true,
      source: { kind: "stripe_product", externalId: "prod_saas", name: "Ledger SaaS" },
    });
    expect(e?.occurredAt.getTime()).toBe(T0 * 1000);
    expect(e?.receivedAt?.getTime()).toBe((T0 + 2 * 86400) * 1000);
  });

  it("a subscription_cycle invoice makes a renewal and carries the invoice tax", () => {
    const e = balanceTransactionToEntry(txn({ id: "txn_2", source: charge({ id: "ch_2", payment_intent: "pi_2" }) }), ctx);
    expect(e).toMatchObject({ type: "renewal", tax: 480n, net: 2900n - 114n - 480n });
  });

  it("without an invoice the charge is a sale on the account itself", () => {
    const e = balanceTransactionToEntry(txn({ source: charge({ payment_intent: null }) }), ctx);
    expect(e).toMatchObject({ type: "sale", productId: null, source: { kind: "stripe_account", externalId: "acct_1", name: "Studio Stripe" } });
  });

  it("refunded and disputed charges keep their status", () => {
    expect(balanceTransactionToEntry(txn({ source: charge({ refunded: true, amount_refunded: 2900 }) }), ctx)?.status).toBe("refunded");
    expect(balanceTransactionToEntry(txn({ source: charge({ disputed: true }) }), ctx)?.status).toBe("disputed");
    expect(balanceTransactionToEntry(txn({ source: charge({ amount_refunded: 1000 }) }), ctx)?.status).toBe("succeeded"); // partial
  });

  it("a sale in another currency keeps the original next to the settled amount (UF-36)", () => {
    const e = balanceTransactionToEntry(
      txn({ id: "txn_4", amount: 5400, fee: 187, net: 5213, exchange_rate: 1.08, source: charge({ id: "ch_4", amount: 5000, currency: "eur", payment_intent: "pi_4" }) }),
      ctx,
    );
    expect(e).toMatchObject({ currency: "USD", gross: 5400n, originalCurrency: "EUR", originalGross: 5000n });
  });

  it("an invoice in a currency other than the settlement currency contributes no tax", () => {
    const e = balanceTransactionToEntry(txn({ source: charge({ payment_intent: "pi_eur" }) }), ctx);
    expect(e?.tax).toBe(0n);
  });

  it("test-mode charges are flagged, never silently mixed in", () => {
    const e = balanceTransactionToEntry(txn({ source: charge({ livemode: false }) }), ctx);
    expect(e).toMatchObject({ livemode: false, environment: "TEST" });
  });

  it("reads the charge when the source was not expanded", () => {
    const e = balanceTransactionToEntry(txn({ source: "ch_9" }), ctx);
    expect(e).toMatchObject({ type: "sale", relatedExternalId: "ch_9", livemode: true, customer: null });
  });
});

describe("refunds, disputes, fees", () => {
  const refund: StripeRefund = { object: "refund", id: "re_1", amount: 2900, charge: "ch_5", created: T0, currency: "usd", payment_intent: "pi_5", reason: "requested_by_customer", status: "succeeded", balance_transaction: "txn_re_1" };
  const dispute: StripeDispute = { object: "dispute", id: "dp_1", amount: 2900, charge: "ch_6", created: T0, currency: "usd", livemode: true, reason: "fraudulent", status: "lost", payment_intent: "pi_6" };

  it("a refund is negative money against its charge", () => {
    const e = balanceTransactionToEntry(txn({ id: "txn_re_1", amount: -2900, fee: 0, net: -2900, reporting_category: "refund", type: "refund", source: refund }), ctx);
    expect(e).toMatchObject({ type: "refund", status: "refunded", relatedExternalId: "ch_5", gross: -2900n, fee: 0n, net: -2900n });
  });

  it("a refund that returns the Stripe fee nets less", () => {
    const e = balanceTransactionToEntry(txn({ id: "txn_re_2", amount: -2900, fee: -114, net: -2786, reporting_category: "refund", type: "refund", source: refund }), ctx);
    expect(e).toMatchObject({ gross: -2900n, fee: -114n, net: -2786n });
  });

  it("a lost dispute is a dispute with its fee; a reversal is a dispute won", () => {
    const lost = balanceTransactionToEntry(txn({ id: "txn_dp_1", amount: -2900, fee: 1500, net: -4400, reporting_category: "dispute", type: "adjustment", source: dispute }), ctx);
    expect(lost).toMatchObject({ type: "dispute", status: "disputed", relatedExternalId: "ch_6", gross: -2900n, fee: 1500n, net: -4400n });
    const won = balanceTransactionToEntry(txn({ id: "txn_dp_2", amount: 2900, fee: -1500, net: 4400, reporting_category: "dispute_reversal", type: "adjustment", source: dispute }), ctx);
    expect(won).toMatchObject({ type: "dispute_won", status: "succeeded", gross: 2900n, fee: -1500n, net: 4400n });
  });

  it("a Stripe fee is a cost with no gross", () => {
    const e = balanceTransactionToEntry(txn({ id: "txn_fee", amount: -5, fee: 0, net: -5, reporting_category: "fee", type: "stripe_fee", source: null, description: "Radar for Fraud Teams" }), ctx);
    expect(e).toMatchObject({ type: "fee", gross: 0n, fee: 5n, net: -5n, description: "Radar for Fraud Teams", source: { kind: "stripe_account" } });
  });

  it("payouts, transfers and reserves are not revenue", () => {
    for (const type of ["payout", "transfer", "reserve_transaction", "topup", "payout_failure"]) {
      expect(balanceTransactionToEntry(txn({ id: `txn_${type}`, type, reporting_category: type, source: null }), ctx)).toBeNull();
    }
  });

  it("anything else is an adjustment", () => {
    const e = balanceTransactionToEntry(txn({ id: "txn_adj", amount: 250, fee: 0, net: 250, reporting_category: "other_adjustment", type: "adjustment", source: null, description: null }), ctx);
    expect(e).toMatchObject({ type: "adjustment", status: "succeeded", gross: 250n, net: 250n, description: "adjustment" });
  });
});

describe("subscriptions and invoices", () => {
  const price: StripePrice = { object: "price", id: "price_y", active: true, currency: "usd", livemode: true, nickname: null, product: "prod_saas", recurring: { interval: "year", interval_count: 1 }, type: "recurring", unit_amount: 29000, unit_amount_decimal: "29000" };
  const sub: StripeSubscription = {
    object: "subscription",
    id: "sub_2",
    cancel_at_period_end: false,
    canceled_at: null,
    created: T0,
    currency: "usd",
    customer: "cus_c",
    ended_at: null,
    livemode: true,
    start_date: T0,
    status: "active",
    items: { object: "list", data: [{ object: "subscription_item", id: "si_2", current_period_end: T0 + 30 * 86400, current_period_start: T0, price, quantity: 2 }], has_more: false, url: "/v1/subscription_items" },
  };

  it("a yearly subscription becomes a row with amount × quantity and MRR ÷ 12", () => {
    const d = subscriptionToDraft(sub, ctx);
    expect(d).toMatchObject({ externalId: "sub_2", currency: "USD", amount: 58000n, interval: "year", intervalCount: 1, customer: "cus_c", productId: "prod_saas", status: "active" });
    expect(d?.raw.mrr).toBe("4833"); // 58000 / 12 = 4833.33…
    expect(d?.source).toEqual({ kind: "stripe_product", externalId: "prod_saas", name: "Ledger SaaS" });
  });

  it("keeps when billing started, when the trial ends and when it ended, for MRR history", () => {
    const d = subscriptionToDraft({ ...sub, start_date: T0 - 86400, trial_end: T0 + 14 * 86400, ended_at: null }, ctx);
    expect(d?.startedAt?.getTime()).toBe((T0 - 86400) * 1000);
    expect(d?.trialEnd?.getTime()).toBe((T0 + 14 * 86400) * 1000);
    expect(d?.endedAt).toBeNull();
    const ended = subscriptionToDraft({ ...sub, status: "canceled", canceled_at: T0, ended_at: T0 + 3600 }, ctx);
    expect(ended?.endedAt?.getTime()).toBe((T0 + 3600) * 1000);
  });

  it("a trial has no MRR yet: nothing has been paid for it", () => {
    expect(subscriptionToDraft({ ...sub, status: "trialing" }, ctx)?.raw.mrr).toBe("0");
    expect(subscriptionToDraft({ ...sub, status: "past_due" }, ctx)?.raw.mrr).toBe("4833");
  });

  it("a canceled subscription has no MRR; a one-off price is no subscription", () => {
    expect(subscriptionToDraft({ ...sub, status: "canceled", canceled_at: T0 }, ctx)?.raw.mrr).toBe("0");
    const oneOff: StripeSubscription = { ...sub, items: { ...sub.items, data: [{ ...sub.items.data[0]!, price: { ...price, recurring: null, type: "one_time" } }] } };
    expect(subscriptionToDraft(oneOff, ctx)).toBeNull();
  });

  it("invoice facts sum the taxes and find the subscription and product", () => {
    const inv = {
      object: "invoice",
      id: "in_2",
      billing_reason: "subscription_cycle",
      created: T0,
      currency: "usd",
      customer: "cus_a",
      livemode: true,
      status: "paid",
      subtotal: 2900,
      total: 3380,
      total_taxes: [
        { amount: 290, type: "tax_rate_details" },
        { amount: 190, type: "tax_rate_details" },
      ],
      parent: { type: "subscription_details", subscription_details: { subscription: "sub_1" } },
      lines: { object: "list", data: [{ object: "line_item", id: "il_1", pricing: { price_details: { price: "price_m", product: "prod_saas" } } }] },
    } as unknown as StripeInvoice;
    expect(invoiceFacts(inv)).toEqual({ invoiceId: "in_2", billingReason: "subscription_cycle", tax: 480, currency: "usd", subscription: "sub_1", productId: "prod_saas" });
  });
});
