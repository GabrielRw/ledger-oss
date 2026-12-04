import { describe, expect, it } from "vitest";
import { customerEventToWebhookEvent, eventToEntry, normalizeEventType, suggestedProjectName, type RCMapContext } from "./map";
import type { RCCustomerEvent, RCWebhookEvent } from "./types";

/** RevenueCat events → ledger entries (SPEC.md → Integrations → RevenueCat). */

const T0 = 1_760_000_000_000;

const ctx: RCMapContext = { projectId: "proj_1", projectName: "Habit Apps", appNames: new Map([["app_ios", "Habit"]]) };

function event(over: Partial<RCWebhookEvent> = {}): RCWebhookEvent {
  return {
    id: "evt_1",
    type: "INITIAL_PURCHASE",
    app_id: "app_ios",
    app_user_id: "cust_1",
    event_timestamp_ms: T0,
    purchased_at_ms: T0 - 1000,
    environment: "PRODUCTION",
    store: "APP_STORE",
    currency: "USD",
    price: 4.99,
    price_in_purchased_currency: 4.99,
    commission_percentage: 0.15,
    tax_percentage: 0,
    product_id: "habit_monthly",
    transaction_id: "tx_1",
    ...over,
  };
}

describe("purchases", () => {
  it("an initial purchase is a sale in the purchased currency, net of commission and tax, on its app", () => {
    const e = eventToEntry(event(), ctx);
    expect(e).toMatchObject({
      externalId: "evt_1",
      relatedExternalId: "tx_1",
      type: "sale",
      status: "succeeded",
      currency: "USD",
      gross: 499n,
      fee: 75n, // 15% of 4.99 = 0.7485 → 0.75
      tax: 0n,
      net: 424n,
      customer: "cust_1",
      productId: "habit_monthly",
      store: "APP_STORE",
      environment: "PRODUCTION",
      livemode: true,
      description: "habit_monthly",
      source: { kind: "rc_app", externalId: "app_ios", name: "Habit" },
    });
    expect(e?.occurredAt.getTime()).toBe(T0 - 1000);
    expect(e?.periodStart).toBeNull(); // no expiration in this event
  });

  it("keeps the period a subscription purchase pays for, for MRR", () => {
    const e = eventToEntry(event({ type: "RENEWAL", purchased_at_ms: T0, expiration_at_ms: T0 + 30 * 86_400_000 }), ctx);
    expect(e?.periodStart?.getTime()).toBe(T0);
    expect(e?.periodEnd?.getTime()).toBe(T0 + 30 * 86_400_000);
    const lifetime = eventToEntry(event({ type: "NON_RENEWING_PURCHASE", purchased_at_ms: T0, expiration_at_ms: null }), ctx);
    expect(lifetime?.periodStart).toBeNull();
    expect(lifetime?.periodEnd).toBeNull();
  });

  it("one event, one id: a webhook's capital UUID and the API's lowercase one are the same sale", () => {
    const id = "96b3adc3-3ef5-4129-b955-99c030dcccac";
    const fromWebhook = eventToEntry(event({ id: id.toUpperCase() }), ctx);
    const fromApi = eventToEntry(customerEventToWebhookEvent({ object: "customer.event", id, type: "INITIAL_PURCHASE", app_id: "app_ios", body: { ...event(), id }, created_at: T0 }), ctx);
    expect(fromWebhook?.externalId).toBe(id);
    expect(fromApi?.externalId).toBe(id);
  });

  it("Apple's Small Business Program: standard-tier App Store sales since its day pay half (30% → 15%)", () => {
    const aug20 = Date.UTC(2026, 7, 20);
    const sbp: RCMapContext = { ...ctx, smallBusinessSince: "2026-08-14" };
    const sale = (over: Partial<RCWebhookEvent>) => eventToEntry(event({ price: 59.99, price_in_purchased_currency: 59.99, purchased_at_ms: aug20, ...over }), sbp);
    expect(sale({ commission_percentage: 0.3 })?.fee).toBe(900n); // 15% of 59.99, not 18.00
    expect(sale({ commission_percentage: 0.215 })?.fee).toBe(645n); // 30% before tax → 15% before tax
    expect(sale({ commission_percentage: 0.15 })?.fee).toBe(900n); // already sent under the program: unchanged
    expect(sale({ commission_percentage: 0.3, purchased_at_ms: Date.UTC(2026, 7, 13) })?.fee).toBe(1800n); // before its day
    expect(sale({ commission_percentage: 0.3, store: "PLAY_STORE" })?.fee).toBe(1800n); // Apple only
    expect(eventToEntry(event({ price: 59.99, price_in_purchased_currency: 59.99, purchased_at_ms: aug20, commission_percentage: 0.3 }), ctx)?.fee).toBe(1800n); // not set
    const refund = eventToEntry(event({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", price: -59.99, price_in_purchased_currency: -59.99, purchased_at_ms: aug20, commission_percentage: 0.3 }), sbp);
    expect(refund?.fee).toBe(-900n); // a refund gives back what the sale paid
  });

  it("a EUR purchase keeps EUR: 4.99 at 30% commission and 20% tax nets 2.49", () => {
    const e = eventToEntry(event({ price: 5.49, price_in_purchased_currency: 4.99, currency: "EUR", commission_percentage: 0.3, tax_percentage: 0.2 }), ctx);
    expect(e).toMatchObject({ currency: "EUR", gross: 499n, fee: 150n, tax: 100n, net: 249n });
  });

  it("percentages never go through floating point: 1.10 at 15% is 0.17, not 0.16499999", () => {
    const e = eventToEntry(event({ price: 1.1, price_in_purchased_currency: 1.1, commission_percentage: 0.15 }), ctx);
    expect(e).toMatchObject({ gross: 110n, fee: 17n, net: 93n });
    const tie = eventToEntry(event({ price: 0.5, price_in_purchased_currency: 0.5, commission_percentage: 0.05 }), ctx);
    expect(tie?.fee).toBe(3n); // 0.025 → ties away from zero
  });

  it("falls back to the USD price when the purchased-currency price is missing", () => {
    const e = eventToEntry(event({ price: 5.49, price_in_purchased_currency: null, currency: "EUR" }), ctx);
    expect(e).toMatchObject({ currency: "USD", gross: 549n });
  });

  it("renewals, trial conversions and product changes", () => {
    expect(eventToEntry(event({ type: "RENEWAL" }), ctx)).toMatchObject({ type: "renewal", description: "Renewal · habit_monthly" });
    expect(eventToEntry(event({ type: "RENEWAL", is_trial_conversion: true }), ctx)).toMatchObject({ type: "renewal", description: "Trial converted · habit_monthly" });
    expect(eventToEntry(event({ type: "PRODUCT_CHANGE", new_product_id: "habit_yearly" }), ctx)).toMatchObject({ type: "sale", description: "Product change · habit_yearly" });
    expect(eventToEntry(event({ type: "NON_RENEWING_PURCHASE" }), ctx)).toMatchObject({ type: "sale" });
  });

  it("free trials, promotional grants and zero prices move no money", () => {
    expect(eventToEntry(event({ price: 0, price_in_purchased_currency: 0, period_type: "TRIAL" }), ctx)).toBeNull();
    expect(eventToEntry(event({ store: "PROMOTIONAL" }), ctx)).toBeNull();
    expect(eventToEntry(event({ price: null, price_in_purchased_currency: null }), ctx)).toBeNull();
  });

  it("sandbox events are marked so the ingest layer skips them", () => {
    expect(eventToEntry(event({ environment: "SANDBOX" }), ctx)).toMatchObject({ livemode: false, environment: "SANDBOX" });
  });

  it("an event without an app lands on the project", () => {
    expect(eventToEntry(event({ app_id: null }), ctx)?.source).toEqual({ kind: "rc_project", externalId: "proj_1", name: "Habit Apps" });
  });

  it("lifecycle events are not money", () => {
    for (const type of ["EXPIRATION", "BILLING_ISSUE", "SUBSCRIBER_ALIAS", "UNCANCELLATION", "TRANSFER", "SUBSCRIPTION_PAUSED", "TEST"]) {
      expect(eventToEntry(event({ type }), ctx)).toBeNull();
    }
    expect(eventToEntry(event({ type: "CANCELLATION", cancel_reason: "UNSUBSCRIBE", price: null }), ctx)).toBeNull();
  });
});

describe("refunds", () => {
  it("a customer-support cancellation is a refund with negative amounts", () => {
    const e = eventToEntry(event({ id: "evt_4", type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", price: -5.49, price_in_purchased_currency: -4.99, currency: "EUR", commission_percentage: 0.3, tax_percentage: 0.2 }), ctx);
    expect(e).toMatchObject({ type: "refund", status: "refunded", currency: "EUR", gross: -499n, fee: -150n, tax: -100n, net: -249n, relatedExternalId: "tx_1", description: "Refund · habit_monthly" });
    expect(e?.occurredAt.getTime()).toBe(T0); // when the refund happened, not the purchase
  });

  it("a refund without a price leaves zero amounts for the ingest layer to fill from the sale", () => {
    const e = eventToEntry(event({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", price: null, price_in_purchased_currency: null }), ctx);
    expect(e).toMatchObject({ type: "refund", gross: 0n, fee: 0n, tax: 0n, net: 0n });
  });

  it("a reversed refund puts the money back as an adjustment", () => {
    const e = eventToEntry(event({ type: "REFUND_REVERSED", price: -4.99, price_in_purchased_currency: -4.99 }), ctx);
    expect(e).toMatchObject({ type: "adjustment", status: "succeeded", gross: 499n, fee: 75n, net: 424n });
  });
});

describe("event shapes", () => {
  it("strips the PURCHASES_ prefix some payloads carry", () => {
    expect(normalizeEventType("PURCHASES_RENEWAL")).toBe("RENEWAL");
    expect(normalizeEventType("renewal")).toBe("RENEWAL");
  });

  it("unwraps a customer-events item into a webhook event", () => {
    const item: RCCustomerEvent = {
      object: "customer.event",
      id: "cev_1",
      app_id: "app_ios",
      type: "PURCHASES_RENEWAL",
      created_at: T0,
      occurred_at: T0 - 5,
      body: { app_user_id: "cust_1", price: 4.99, currency: "USD" },
    };
    expect(customerEventToWebhookEvent(item)).toMatchObject({ id: "cev_1", type: "RENEWAL", app_id: "app_ios", app_user_id: "cust_1", event_timestamp_ms: T0 - 5 });
    const withBodyId = customerEventToWebhookEvent({ ...item, body: { ...item.body, id: "evt_9", event_timestamp_ms: T0 } });
    expect(withBodyId).toMatchObject({ id: "evt_9", event_timestamp_ms: T0 });
  });
});

describe("suggested projects (PRJ-1)", () => {
  it("one product on several stores shares a project", () => {
    expect(suggestedProjectName("Habit (App Store)", "app_store")).toBe("Habit");
    expect(suggestedProjectName("Habit (Play Store)", "play_store")).toBe("Habit");
    expect(suggestedProjectName("Habit (mac app store)", "mac_app_store")).toBe("Habit");
  });

  it("other names stay as they are", () => {
    expect(suggestedProjectName("Habit", "app_store")).toBe("Habit");
    expect(suggestedProjectName("Habit Web", "stripe")).toBe("Habit Web");
    expect(suggestedProjectName("Habit (Pro)", "app_store")).toBe("Habit (Pro)");
    expect(suggestedProjectName("(iOS)", "app_store")).toBe("(iOS)");
  });

  it("Test Store suggests no project", () => {
    expect(suggestedProjectName("Test Store", "test_store")).toBeNull();
  });
});
