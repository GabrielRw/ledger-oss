import { monthlyRecurring, MRR_STATUSES, type EntryDraft, type EntryStatus, type EntryType, type SubscriptionDraft } from "@/ingest/types";
import type {
  StripeBalanceTransaction,
  StripeCharge,
  StripeDispute,
  StripeInvoice,
  StripeRefund,
  StripeSubscription,
} from "./types";

/** What a backfill learns about an invoice, keyed by the PaymentIntent that paid it. */
export type InvoiceFacts = {
  invoiceId: string;
  billingReason: string | null;
  /** Sum of `total_taxes`, in the invoice currency's minor units. */
  tax: number;
  currency: string;
  subscription: string | null;
  productId: string | null;
};

export type StripeMapContext = {
  /** PaymentIntent id → invoice facts, from `invoice_payments` + `invoices`. */
  invoicesByPaymentIntent?: ReadonlyMap<string, InvoiceFacts>;
  /** Product id → name, for the source label. */
  productNames?: ReadonlyMap<string, string>;
  /** Stripe account id, the account-level source. */
  accountId: string;
  accountName: string;
};

const SKIPPED_TYPES = new Set([
  "payout",
  "payout_cancel",
  "payout_failure",
  "payout_minimum_balance_hold",
  "payout_minimum_balance_release",
  "transfer",
  "transfer_cancel",
  "transfer_failure",
  "transfer_refund",
  "topup",
  "topup_reversal",
  "reserve_transaction",
  "reserved_funds",
  "reserve_hold",
  "reserve_release",
  "application_fee",
  "application_fee_refund",
  "connect_collection_transfer",
  "payment_network_reserve_hold",
  "payment_network_reserve_release",
  "obligation_outbound",
  "obligation_reversal_inbound",
  "inbound_transfer",
  "inbound_transfer_reversal",
  "anticipation_repayment",
  "advance",
  "advance_funding",
  "issuing_authorization_hold",
  "issuing_authorization_release",
  "issuing_transaction",
  "issuing_dispute",
  "contribution",
  "climate_order_purchase",
  "climate_order_refund",
  "tax_fund",
]);

function sourceObject(txn: StripeBalanceTransaction): Record<string, unknown> | null {
  return txn.source && typeof txn.source === "object" ? (txn.source as Record<string, unknown>) : null;
}

function customerId(v: unknown): string | null {
  if (!v) return null;
  if (typeof v === "string") return v;
  if (typeof v === "object" && v && "id" in v) return String((v as { id: unknown }).id);
  return null;
}

/**
 * One balance transaction → one ledger entry, or null when it is not money
 * the business earned or spent (payouts, transfers, reserves). Pure.
 */
export function balanceTransactionToEntry(txn: StripeBalanceTransaction, ctx: StripeMapContext): EntryDraft | null {
  if (SKIPPED_TYPES.has(txn.type)) return null;
  const src = sourceObject(txn);
  const livemode = typeof src?.livemode === "boolean" ? (src.livemode as boolean) : true;
  const occurredAt = new Date(txn.created * 1000);
  const receivedAt = new Date(txn.available_on * 1000);
  const currency = txn.currency.toUpperCase();
  const base = {
    externalId: txn.id,
    occurredAt,
    receivedAt,
    currency,
    livemode,
    store: "STRIPE",
    environment: livemode ? "PRODUCTION" : "TEST",
    raw: txn as unknown as Record<string, unknown>,
    source: { kind: "stripe_account" as const, externalId: ctx.accountId, name: ctx.accountName },
  };

  switch (txn.reporting_category || txn.type) {
    case "charge":
    case "payment": {
      const charge = src && src.object === "charge" ? (src as unknown as StripeCharge) : null;
      const facts = charge?.payment_intent ? ctx.invoicesByPaymentIntent?.get(charge.payment_intent) : undefined;
      const type: EntryType = facts?.billingReason === "subscription_cycle" ? "renewal" : "sale";
      let status: EntryStatus = "succeeded";
      if (charge?.disputed) status = "disputed";
      else if (charge?.refunded || (charge && charge.amount_refunded >= charge.amount && charge.amount > 0)) status = "refunded";
      const tax = facts && facts.currency.toUpperCase() === currency ? BigInt(facts.tax) : 0n;
      const gross = BigInt(txn.amount);
      const fee = BigInt(txn.fee);
      const productId = facts?.productId ?? null;
      const original =
        charge && charge.currency.toUpperCase() !== currency
          ? { originalCurrency: charge.currency.toUpperCase(), originalGross: BigInt(charge.amount) }
          : {};
      return {
        ...base,
        ...original,
        relatedExternalId: charge?.id ?? (typeof txn.source === "string" ? txn.source : null),
        type,
        status,
        gross,
        fee,
        tax,
        net: gross - fee - tax,
        description: charge?.description || txn.description || null,
        customer: customerId(charge?.customer),
        productId,
        source: productId
          ? { kind: "stripe_product", externalId: productId, name: ctx.productNames?.get(productId) ?? productId }
          : base.source,
      };
    }
    case "refund":
    case "payment_refund": {
      const refund = src && src.object === "refund" ? (src as unknown as StripeRefund) : null;
      const gross = BigInt(txn.amount); // negative
      const fee = BigInt(txn.fee); // negative when Stripe returns its fee
      return {
        ...base,
        relatedExternalId: refund?.charge ?? null,
        type: "refund",
        status: "refunded",
        gross,
        fee,
        tax: 0n,
        net: gross - fee,
        description: txn.description || (refund?.reason ? `Refund: ${refund.reason}` : "Refund"),
        customer: null,
      };
    }
    case "dispute":
    case "dispute_reversal": {
      const dispute = src && src.object === "dispute" ? (src as unknown as StripeDispute) : null;
      const won = txn.reporting_category === "dispute_reversal" || txn.amount > 0;
      const gross = BigInt(txn.amount);
      const fee = BigInt(txn.fee);
      return {
        ...base,
        relatedExternalId: dispute?.charge ?? null,
        type: won ? "dispute_won" : "dispute",
        status: won ? "succeeded" : "disputed",
        gross,
        fee,
        tax: 0n,
        net: gross - fee,
        description: txn.description || (dispute?.reason ? `Dispute: ${dispute.reason}` : "Dispute"),
      };
    }
    case "fee":
    case "stripe_fee":
    case "tax_fee":
    case "stripe_fx_fee": {
      const net = BigInt(txn.net);
      return {
        ...base,
        relatedExternalId: null,
        type: "fee",
        status: "succeeded",
        gross: 0n,
        fee: -net,
        tax: 0n,
        net,
        description: txn.description || "Stripe fee",
      };
    }
    default: {
      // adjustment, other_adjustment, refund_failure, payment_failure_refund, …
      const gross = BigInt(txn.amount);
      const fee = BigInt(txn.fee);
      return {
        ...base,
        relatedExternalId: typeof txn.source === "string" ? txn.source : ((src?.id as string | undefined) ?? null),
        type: "adjustment",
        status: "succeeded",
        gross,
        fee,
        tax: 0n,
        net: gross - fee,
        description: txn.description || txn.type,
      };
    }
  }
}

/** A Stripe subscription → the MRR row. Null when it has no recurring price. */
export function subscriptionToDraft(sub: StripeSubscription, ctx: StripeMapContext): SubscriptionDraft | null {
  const item = sub.items?.data?.[0];
  const price = item?.price;
  if (!item || !price?.recurring || price.unit_amount === null) return null;
  const quantity = BigInt(item.quantity ?? 1);
  const amount = BigInt(price.unit_amount) * quantity;
  const productId = typeof price.product === "string" ? price.product : price.product.id;
  const active = MRR_STATUSES.includes(sub.status);
  const at = (s: number | null | undefined) => (typeof s === "number" ? new Date(s * 1000) : null);
  return {
    externalId: sub.id,
    source: { kind: "stripe_product", externalId: productId, name: ctx.productNames?.get(productId) ?? productId },
    status: sub.status,
    currency: price.currency.toUpperCase(),
    amount,
    interval: price.recurring.interval,
    intervalCount: price.recurring.interval_count,
    customer: customerId(sub.customer),
    productId,
    currentPeriodEnd: item.current_period_end ? new Date(item.current_period_end * 1000) : null,
    canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
    startedAt: at(sub.start_date) ?? at(sub.created),
    trialEnd: at(sub.trial_end),
    endedAt: at(sub.ended_at),
    livemode: sub.livemode,
    raw: { ...(sub as unknown as Record<string, unknown>), mrr: active ? monthlyRecurring(amount, price.recurring.interval, price.recurring.interval_count).toString() : "0" },
  };
}

/** Facts about an invoice worth keeping for the charges that paid it. */
export function invoiceFacts(inv: StripeInvoice): InvoiceFacts {
  const lines = (inv as unknown as { lines?: { data?: { pricing?: { price_details?: { product?: string } } }[] } }).lines;
  const productId = lines?.data?.[0]?.pricing?.price_details?.product ?? null;
  return {
    invoiceId: inv.id,
    billingReason: inv.billing_reason,
    tax: (inv.total_taxes ?? []).reduce((sum, t) => sum + (t.amount ?? 0), 0),
    currency: inv.currency,
    subscription: inv.parent?.subscription_details?.subscription ?? null,
    productId,
  };
}

export { type StripeBalanceTransaction };
