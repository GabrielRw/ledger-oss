import { Rational } from "@/engine/rational";
import type { EntryDraft, EntryType } from "@/ingest/types";
import { decimalToMinor, minorUnitDigits } from "@/lib/format";
import type { RCCustomerEvent, RCWebhookEvent } from "./types";

/**
 * RevenueCat events → ledger entries (SPEC.md → Integrations → RevenueCat).
 * Revenue events: INITIAL_PURCHASE, RENEWAL, NON_RENEWING_PURCHASE,
 * PRODUCT_CHANGE. Refunds arrive as CANCELLATION with reason
 * CUSTOMER_SUPPORT; REFUND_REVERSED restores them. Sandbox never counts.
 */

const REVENUE_TYPES: Record<string, EntryType> = {
  INITIAL_PURCHASE: "sale",
  RENEWAL: "renewal",
  NON_RENEWING_PURCHASE: "sale",
  PRODUCT_CHANGE: "sale",
};

/** A trailing "(App Store)", "(Play Store)"…: the same product on another store. */
const STORE_SUFFIX = /\s*\((?:(?:mac )?app store|play store|google play|amazon(?: appstore)?|stripe|web(?: billing)?|revenuecat billing|roku|paddle|ios|ipados|macos|android)\)$/i;

/**
 * PRJ-1: the project a RevenueCat app suggests. One product sold on several
 * stores shares one project; Test Store is sandbox only, so it suggests none.
 */
export function suggestedProjectName(appName: string, appType: string | null | undefined): string | null {
  if (appType === "test_store") return null;
  return appName.replace(STORE_SUFFIX, "").trim() || appName;
}

export type RCMapContext = {
  projectId: string;
  projectName: string;
  appNames?: ReadonlyMap<string, string>;
  /** YYYY-MM-DD: Apple's Small Business Program took effect (UTC day). */
  smallBusinessSince?: string | null;
};

const APPLE_STORES = new Set(["APP_STORE", "MAC_APP_STORE"]);
/** Above this, a commission is Apple's standard 30% tier (RevenueCat reports it on the price before tax: 0.21 to 0.30). */
const STANDARD_TIER_MIN = Rational.parse("0.18");

/**
 * Apple's commission for a sale, as a fraction of the price paid. RevenueCat
 * only applies the Small Business Program to events it sends after the program
 * is set in its dashboard, so an earlier sale since the program's day still
 * carries the standard tier: halved here (30% → 15%). Rates already at 15%
 * (sent under the program, or a subscription's second year) stay as they are.
 */
export function storeCommission(fraction: number | null | undefined, store: string | null, at: Date, ctx: RCMapContext): Rational | null {
  if (!fraction) return null;
  const rate = Rational.parse(trimNumber(fraction));
  const day = at.toISOString().slice(0, 10);
  if (ctx.smallBusinessSince && store && APPLE_STORES.has(store) && day >= ctx.smallBusinessSince && rate.gt(STANDARD_TIER_MIN)) {
    return rate.div(Rational.of(2n));
  }
  return rate;
}

/** JSON numbers → exact minor units via their shortest decimal text. */
function toMinor(amount: number, currency: string): bigint {
  const digits = minorUnitDigits(currency);
  const text = Rational.parse(trimNumber(amount)).roundTo(digits).toFixed(digits);
  return decimalToMinor(text, currency);
}

function trimNumber(n: number): string {
  if (!Number.isFinite(n)) throw new RangeError(`Not a finite amount: ${n}`);
  const s = n.toString();
  if (/e/i.test(s)) return n.toFixed(10).replace(/\.?0+$/, "");
  return s;
}

/** `gross × fraction`, rounded to the currency's minor unit, ties away from zero. */
function portion(gross: bigint, fraction: number | Rational | null | undefined): bigint {
  if (!fraction) return 0n;
  const rate = fraction instanceof Rational ? fraction : Rational.parse(trimNumber(fraction));
  return Rational.of(gross).mul(rate).roundHalfAwayFromZero();
}

/**
 * One event, one id: webhooks send RevenueCat's event UUIDs in capitals and
 * the customer-events API in lowercase, so both are stored lowercase (else a
 * sale that arrives both ways is counted twice).
 */
export function eventId(id: string): string {
  return id.toLowerCase();
}

export function normalizeEventType(type: string): string {
  return type.replace(/^PURCHASES_/, "").toUpperCase();
}

/** Webhook body or customer-events item → one entry, or null when no money moved. */
export function eventToEntry(event: RCWebhookEvent, ctx: RCMapContext): EntryDraft | null {
  const type = normalizeEventType(event.type);
  const environment = (event.environment ?? "PRODUCTION").toUpperCase();
  const store = event.store?.toUpperCase() ?? null;
  const livemode = environment !== "SANDBOX";
  const appId = event.app_id ?? null;
  const source = appId ? { kind: "rc_app" as const, externalId: appId, name: ctx.appNames?.get(appId) ?? appId } : { kind: "rc_project" as const, externalId: ctx.projectId, name: ctx.projectName };
  const currency = (event.currency ?? "USD").toUpperCase();
  const price = typeof event.price_in_purchased_currency === "number" ? event.price_in_purchased_currency : typeof event.price === "number" ? event.price : null;
  const priceCurrency = typeof event.price_in_purchased_currency === "number" ? currency : "USD";
  const base = {
    source,
    livemode,
    environment,
    store,
    customer: event.app_user_id ?? null,
    productId: event.product_id ?? null,
    raw: event as unknown as Record<string, unknown>,
  };

  const entryType = REVENUE_TYPES[type];
  if (entryType) {
    if (store === "PROMOTIONAL" || price === null || price === 0) return null;
    const gross = toMinor(price, priceCurrency);
    const fee = portion(gross, storeCommission(event.commission_percentage, store, new Date(event.purchased_at_ms ?? event.event_timestamp_ms), ctx));
    const tax = portion(gross, event.tax_percentage);
    const periodStart = typeof event.purchased_at_ms === "number" ? new Date(event.purchased_at_ms) : null;
    const periodEnd = typeof event.expiration_at_ms === "number" ? new Date(event.expiration_at_ms) : null;
    return {
      ...base,
      externalId: eventId(event.id),
      relatedExternalId: event.transaction_id ?? null,
      type: entryType,
      status: "succeeded",
      occurredAt: new Date(event.purchased_at_ms ?? event.event_timestamp_ms),
      receivedAt: null,
      periodStart: periodStart && periodEnd ? periodStart : null,
      periodEnd: periodStart && periodEnd ? periodEnd : null,
      currency: priceCurrency,
      gross,
      fee,
      tax,
      net: gross - fee - tax,
      description: describe(type, event),
    };
  }

  if (type === "CANCELLATION" && event.cancel_reason === "CUSTOMER_SUPPORT") {
    // A refund. The price is negative when known; the ingest layer fills in
    // the original amounts when it is missing.
    const known = price !== null && price !== 0;
    const gross = known ? -absMinor(price, priceCurrency) : 0n;
    const fee = portion(gross, storeCommission(event.commission_percentage, store, new Date(event.purchased_at_ms ?? event.event_timestamp_ms), ctx));
    const tax = portion(gross, event.tax_percentage);
    return {
      ...base,
      externalId: eventId(event.id),
      relatedExternalId: event.transaction_id ?? null,
      type: "refund",
      status: "refunded",
      occurredAt: new Date(event.event_timestamp_ms),
      receivedAt: null,
      currency: priceCurrency,
      gross,
      fee,
      tax,
      net: gross - fee - tax,
      description: `Refund · ${event.product_id ?? ""}`.trim(),
    };
  }

  if (type === "REFUND_REVERSED") {
    const known = price !== null && price !== 0;
    const gross = known ? absMinor(price, priceCurrency) : 0n;
    const fee = portion(gross, storeCommission(event.commission_percentage, store, new Date(event.purchased_at_ms ?? event.event_timestamp_ms), ctx));
    const tax = portion(gross, event.tax_percentage);
    return {
      ...base,
      externalId: eventId(event.id),
      relatedExternalId: event.transaction_id ?? null,
      type: "adjustment",
      status: "succeeded",
      occurredAt: new Date(event.event_timestamp_ms),
      receivedAt: null,
      currency: priceCurrency,
      gross,
      fee,
      tax,
      net: gross - fee - tax,
      description: `Refund reversed · ${event.product_id ?? ""}`.trim(),
    };
  }

  return null;
}

function absMinor(price: number, currency: string): bigint {
  const m = toMinor(price, currency);
  return m < 0n ? -m : m;
}

function describe(type: string, event: RCWebhookEvent): string {
  const product = event.product_id ?? "";
  switch (type) {
    case "RENEWAL":
      return event.is_trial_conversion ? `Trial converted · ${product}` : `Renewal · ${product}`;
    case "PRODUCT_CHANGE":
      return `Product change · ${event.new_product_id ?? product}`;
    default:
      return product;
  }
}

/** A customer-events item is a webhook event wrapped with its own id and app. */
export function customerEventToWebhookEvent(item: RCCustomerEvent): RCWebhookEvent {
  const body = item.body as Partial<RCWebhookEvent>;
  return {
    ...body,
    id: typeof body.id === "string" ? body.id : item.id,
    type: normalizeEventType(item.type),
    app_id: body.app_id ?? item.app_id ?? null,
    event_timestamp_ms: typeof body.event_timestamp_ms === "number" ? body.event_timestamp_ms : (item.occurred_at ?? item.created_at),
  } as RCWebhookEvent;
}
