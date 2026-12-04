/**
 * The slice of Stripe's API objects Ledger reads, from the official SDK's
 * types for API version 2026-09-30.endive. Amounts are minor units.
 */

export type StripeList<T> = { object: "list"; data: T[]; has_more: boolean; url: string };

export type StripeCharge = {
  object: "charge";
  id: string;
  amount: number;
  amount_captured: number;
  amount_refunded: number;
  balance_transaction: string | null;
  created: number;
  currency: string;
  customer: string | { id: string } | null;
  description: string | null;
  disputed: boolean;
  livemode: boolean;
  metadata: Record<string, string>;
  payment_intent: string | null;
  paid: boolean;
  refunded: boolean;
  status: "succeeded" | "pending" | "failed";
  receipt_email: string | null;
  billing_details?: { email?: string | null; name?: string | null } | null;
};

export type StripeRefund = {
  object: "refund";
  id: string;
  amount: number;
  charge: string | null;
  created: number;
  currency: string;
  payment_intent: string | null;
  reason: string | null;
  status: string | null;
  balance_transaction: string | null;
};

export type StripeDispute = {
  object: "dispute";
  id: string;
  amount: number;
  charge: string;
  created: number;
  currency: string;
  livemode: boolean;
  reason: string;
  status: "lost" | "needs_response" | "prevented" | "under_review" | "warning_closed" | "warning_needs_response" | "warning_under_review" | "won" | string;
  payment_intent: string | null;
};

export type StripeBalanceTransactionSource =
  | StripeCharge
  | StripeRefund
  | StripeDispute
  | { object: string; id: string; [k: string]: unknown };

export type StripeBalanceTransaction = {
  object: "balance_transaction";
  id: string;
  amount: number;
  available_on: number;
  created: number;
  currency: string;
  description: string | null;
  exchange_rate: number | null;
  fee: number;
  fee_details: { amount: number; currency: string; description: string | null; type: string }[];
  net: number;
  reporting_category: string;
  source: string | StripeBalanceTransactionSource | null;
  status: "available" | "pending" | string;
  type: string;
};

export type StripeInvoice = {
  object: "invoice";
  id: string;
  billing_reason: string | null;
  created: number;
  currency: string;
  customer: string | null;
  livemode: boolean;
  status: string | null;
  subtotal: number;
  total: number;
  total_taxes: { amount: number; type: string }[] | null;
  parent: { type: string; subscription_details?: { subscription: string } | null } | null;
};

export type StripeInvoicePayment = {
  object: "invoice_payment";
  id: string;
  invoice: string;
  amount_paid: number | null;
  currency: string;
  livemode: boolean;
  status: string;
  payment: { type: string; payment_intent?: string; charge?: string; payment_record?: string };
};

export type StripePrice = {
  object: "price";
  id: string;
  active: boolean;
  currency: string;
  livemode: boolean;
  nickname: string | null;
  product: string | { id: string; name: string };
  recurring: { interval: "day" | "week" | "month" | "year"; interval_count: number } | null;
  type: "one_time" | "recurring";
  unit_amount: number | null;
  unit_amount_decimal: string | null;
};

export type StripeSubscriptionItem = {
  object: "subscription_item";
  id: string;
  current_period_end: number;
  current_period_start: number;
  price: StripePrice;
  quantity?: number;
};

export type StripeSubscription = {
  object: "subscription";
  id: string;
  cancel_at_period_end: boolean;
  canceled_at: number | null;
  created: number;
  currency: string;
  customer: string | { id: string };
  ended_at: number | null;
  items: StripeList<StripeSubscriptionItem>;
  livemode: boolean;
  start_date: number;
  status: "active" | "canceled" | "incomplete" | "incomplete_expired" | "past_due" | "paused" | "trialing" | "unpaid" | string;
  trial_end?: number | null;
};

export type StripeProduct = { object: "product"; id: string; name: string; active: boolean; livemode: boolean };

export type StripeAccount = {
  object: "account";
  id: string;
  business_profile?: { name?: string | null } | null;
  settings?: { dashboard?: { display_name?: string | null } | null } | null;
  default_currency?: string;
  country?: string;
};

export type StripeEvent = {
  object: "event";
  id: string;
  api_version: string | null;
  created: number;
  livemode: boolean;
  type: string;
  account?: string;
  data: { object: Record<string, unknown> & { object?: string; id?: string } };
};
