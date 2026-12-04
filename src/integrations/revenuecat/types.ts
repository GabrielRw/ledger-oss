/** The slice of RevenueCat's API v2 and webhook payloads Ledger reads. */

export type RCList<T> = { object: "list"; items: T[]; next_page?: string | null; url: string };

export type RCProject = { object: "project"; id: string; name: string; created_at: number };

export type RCApp = {
  object: "app";
  id: string;
  name: string;
  type: "app_store" | "mac_app_store" | "play_store" | "amazon" | "stripe" | "rc_billing" | "roku" | "paddle" | "test_store" | string;
  project_id: string;
  created_at: number;
  app_store?: { bundle_id?: string };
  play_store?: { package_name?: string };
  stripe?: { stripe_account_id?: string | null };
};

export type RCCustomer = { object: "customer"; id: string; project_id: string; first_seen_at: number; last_seen_at?: number };

/** `/customers/{id}/events` items: the webhook body, wrapped. */
export type RCCustomerEvent = {
  object: "customer.event";
  id: string;
  app_id?: string | null;
  type: string;
  body: Record<string, unknown>;
  created_at: number;
  occurred_at?: number | null;
};

export type RCOverviewMetric = {
  object: "overview_metric";
  id: string;
  name: string;
  unit: string;
  period: "P0D" | "P28D";
  value: number;
  last_updated_at: number | null;
};

export type RCWebhookIntegration = {
  object: "webhook_integration";
  id: string;
  name: string;
  url: string;
  environment: "production" | "sandbox" | null;
  event_types?: string[] | null;
  app_id?: string | null;
  signing_secret?: string;
};

/** Webhook body: `{ api_version, event }`. Fields per the Event Types and Fields reference. */
export type RCWebhookEvent = {
  id: string;
  type: string;
  app_id?: string | null;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  event_timestamp_ms: number;
  purchased_at_ms?: number;
  expiration_at_ms?: number | null;
  environment?: "SANDBOX" | "PRODUCTION" | string;
  store?: string;
  currency?: string | null;
  price?: number | null;
  price_in_purchased_currency?: number | null;
  tax_percentage?: number | null;
  commission_percentage?: number | null;
  takehome_percentage?: number | null;
  product_id?: string;
  new_product_id?: string | null;
  period_type?: string;
  transaction_id?: string;
  original_transaction_id?: string;
  cancel_reason?: string;
  expiration_reason?: string;
  renewal_number?: number;
  is_trial_conversion?: boolean;
  country_code?: string;
  [key: string]: unknown;
};

export type RCWebhookBody = { api_version: string; event: RCWebhookEvent };
