// Mock Stripe, RevenueCat and FX endpoints for the Playwright flows.
// Start: node tests/mocks/providers.mjs  (port 4010; MOCK_PORT overrides)
// Keys: Stripe rk_live_mock_full · rk_live_mock_noscope · RevenueCat rc_mock_full · rc_mock_nowebhook · rc_mock_noapps · rc_mock_quiet (apps, no history)
// OAuth: a Stripe App (client ca_mock, developer key sk_test_mock_platform) and a RevenueCat client (rc_client_mock / rc_secret_mock).
// Consent is automatic: authorize redirects straight back with a code.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 4010);
const now = Math.floor(Date.now() / 1000);
const daysAgo = (d) => now - d * 86400;
const ms = (sec) => sec * 1000;

/* ---------------------------------- Stripe ---------------------------------- */

const ACCOUNT = { object: "account", id: "acct_mock1", settings: { dashboard: { display_name: "Studio Stripe" } }, default_currency: "usd" };
const products = [{ object: "product", id: "prod_saas", name: "Ledger SaaS", active: true, livemode: true }];
const priceM = { object: "price", id: "price_m", active: true, currency: "usd", livemode: true, nickname: null, product: "prod_saas", recurring: { interval: "month", interval_count: 1 }, type: "recurring", unit_amount: 2900, unit_amount_decimal: "2900" };
const priceY = { ...priceM, id: "price_y", recurring: { interval: "year", interval_count: 1 }, unit_amount: 29000, unit_amount_decimal: "29000" };

function charge(id, { amount, currency = "usd", created, pi, customer = "cus_a", refunded = false, disputed = false, livemode = true, description = null }) {
  return { object: "charge", id, amount, amount_captured: amount, amount_refunded: refunded ? amount : 0, balance_transaction: `txn_${id.slice(3)}`, created, currency, customer, description, disputed, livemode, metadata: {}, payment_intent: pi, paid: true, refunded, status: "succeeded", receipt_email: null };
}

const charges = [
  charge("ch_1", { amount: 2900, created: daysAgo(60), pi: "pi_1", description: "Subscription creation" }),
  charge("ch_2", { amount: 2900, created: daysAgo(30), pi: "pi_2", description: "Subscription update" }),
  charge("ch_3", { amount: 29000, created: daysAgo(20), pi: "pi_3", customer: "cus_c", description: "Yearly plan" }),
  charge("ch_4", { amount: 5000, currency: "eur", created: daysAgo(10), pi: "pi_4", customer: "cus_e", description: "Consulting hour" }),
  charge("ch_5", { amount: 2900, created: daysAgo(5), pi: "pi_5", refunded: true, description: "Subscription update" }),
  charge("ch_6", { amount: 2900, created: daysAgo(15), pi: "pi_6", customer: "cus_d", disputed: true, description: "Subscription update" }),
  charge("ch_test", { amount: 999, created: daysAgo(4), pi: "pi_t", livemode: false, description: "Test mode" }),
];
// Arrives after the backfill, through a webhook: listed only when asked for by id or source.
const lateCharge = charge("ch_7", { amount: 1900, created: daysAgo(1), pi: "pi_7", customer: "cus_f", description: "Late sale" });
const refund = { object: "refund", id: "re_1", amount: 2900, charge: "ch_5", created: daysAgo(3), currency: "usd", payment_intent: "pi_5", reason: "requested_by_customer", status: "succeeded", balance_transaction: "txn_re_1" };
const dispute = { object: "dispute", id: "dp_1", amount: 2900, charge: "ch_6", created: daysAgo(12), currency: "usd", livemode: true, reason: "fraudulent", status: "lost", payment_intent: "pi_6", balance_transactions: [] };

function txn(id, { amount, fee, currency = "usd", created, type, category, source, exchange_rate = null, description = null }) {
  return { object: "balance_transaction", id, amount, available_on: created + 2 * 86400, created, currency, description, exchange_rate, fee, fee_details: fee ? [{ amount: fee, currency, description: "Stripe processing fees", type: "stripe_fee" }] : [], net: amount - fee, reporting_category: category, source, status: "available", type };
}

const transactions = [
  txn("txn_1", { amount: 2900, fee: 114, created: daysAgo(60), type: "charge", category: "charge", source: "ch_1" }),
  txn("txn_2", { amount: 2900, fee: 114, created: daysAgo(30), type: "charge", category: "charge", source: "ch_2" }),
  txn("txn_3", { amount: 29000, fee: 871, created: daysAgo(20), type: "charge", category: "charge", source: "ch_3" }),
  txn("txn_4", { amount: 5400, fee: 187, created: daysAgo(10), type: "charge", category: "charge", source: "ch_4", exchange_rate: 1.08 }),
  txn("txn_5", { amount: 2900, fee: 114, created: daysAgo(5), type: "charge", category: "charge", source: "ch_5" }),
  txn("txn_re_1", { amount: -2900, fee: 0, created: daysAgo(3), type: "refund", category: "refund", source: "re_1", description: "REFUND FOR CHARGE (Subscription update)" }),
  txn("txn_6", { amount: 2900, fee: 114, created: daysAgo(15), type: "charge", category: "charge", source: "ch_6" }),
  txn("txn_dp_1", { amount: -2900, fee: 1500, created: daysAgo(12), type: "adjustment", category: "dispute", source: "dp_1", description: "Chargeback withdrawal for ch_6" }),
  txn("txn_fee_1", { amount: -5, fee: 0, created: daysAgo(8), type: "stripe_fee", category: "fee", source: null, description: "Radar for Fraud Teams" }),
  txn("txn_po_1", { amount: -31000, fee: 0, created: daysAgo(2), type: "payout", category: "payout", source: "po_1" }),
  txn("txn_test", { amount: 999, fee: 59, created: daysAgo(4), type: "charge", category: "charge", source: "ch_test" }),
];
const lateTransactions = [txn("txn_7", { amount: 1900, fee: 85, created: daysAgo(1), type: "charge", category: "charge", source: "ch_7" })];
dispute.balance_transactions = [transactions.find((t) => t.id === "txn_dp_1")];

const sourcesById = Object.fromEntries([...charges, lateCharge, refund, dispute].map((o) => [o.id, o]));

function invoice(id, { billing_reason, created, tax = 0, subscription = "sub_1", product = "prod_saas" }) {
  return { object: "invoice", id, billing_reason, created, currency: "usd", customer: "cus_a", livemode: true, status: "paid", subtotal: 2900, total: 2900, total_taxes: tax ? [{ amount: tax, type: "tax_rate_details" }] : [], parent: { type: "subscription_details", subscription_details: { subscription } }, lines: { object: "list", data: [{ object: "line_item", id: `il_${id}`, pricing: { price_details: { price: "price_m", product } } }] } };
}
const invoices = { in_1: invoice("in_1", { billing_reason: "subscription_create", created: daysAgo(60) }), in_2: invoice("in_2", { billing_reason: "subscription_cycle", created: daysAgo(30), tax: 483 }), in_3: invoice("in_3", { billing_reason: "subscription_create", created: daysAgo(20), subscription: "sub_2" }), in_5: invoice("in_5", { billing_reason: "subscription_cycle", created: daysAgo(5) }) };
const invoicePayments = [
  { id: "inpay_1", invoice: "in_1", pi: "pi_1", created: daysAgo(60) },
  { id: "inpay_2", invoice: "in_2", pi: "pi_2", created: daysAgo(30) },
  { id: "inpay_3", invoice: "in_3", pi: "pi_3", created: daysAgo(20) },
  { id: "inpay_5", invoice: "in_5", pi: "pi_5", created: daysAgo(5) },
].map((p) => ({ object: "invoice_payment", id: p.id, invoice: p.invoice, amount_paid: 2900, currency: "usd", livemode: true, status: "paid", created: p.created, payment: { type: "payment_intent", payment_intent: p.pi } }));

function sub(id, { status, price, customer, created }) {
  return { object: "subscription", id, cancel_at_period_end: false, canceled_at: status === "canceled" ? daysAgo(1) : null, created, currency: "usd", customer, ended_at: null, livemode: true, start_date: created, status, items: { object: "list", data: [{ object: "subscription_item", id: `si_${id}`, current_period_end: now + 20 * 86400, current_period_start: now - 10 * 86400, price, quantity: 1, subscription: id }], has_more: false, url: `/v1/subscription_items?subscription=${id}` } };
}
const subscriptions = [sub("sub_1", { status: "active", price: priceM, customer: "cus_a", created: daysAgo(60) }), sub("sub_2", { status: "active", price: priceY, customer: "cus_c", created: daysAgo(20) }), sub("sub_3", { status: "canceled", price: priceM, customer: "cus_d", created: daysAgo(90) })];

const STRIPE_KEYS = { rk_live_mock_full: "full", rk_live_mock_noscope: "noscope", rk_test_mock_full: "full" };

// MOCK_PAGE_SIZE shrinks every list page, to make backfills take several pages (and slices).
const PAGE_CAP = Number(process.env.MOCK_PAGE_SIZE ?? 100);

function stripeList(items, q, key) {
  const limit = Math.min(Number(q.get("limit") ?? 10), 100, PAGE_CAP);
  let data = items;
  const after = q.get("starting_after");
  if (after) {
    const i = data.findIndex((x) => x.id === after);
    data = i >= 0 ? data.slice(i + 1) : [];
  }
  const page = data.slice(0, limit);
  return { object: "list", data: page, has_more: data.length > limit, url: key };
}

function handleStripe(req, res, url, body, raw) {
  const auth = req.headers.authorization ?? "";
  if (url.pathname === "/stripe/v1/oauth/token") return stripeOAuthToken(req, res, raw);
  const mode = STRIPE_KEYS[auth.replace("Bearer ", "")] ?? oauth.stripeTokens.get(auth.replace("Bearer ", ""));
  if (!mode) return json(res, 401, { error: { type: "invalid_request_error", message: "Invalid API Key provided" } });
  const path = url.pathname.replace(/^\/stripe/, "");
  const q = url.searchParams;
  const expand = q.getAll("expand[]");
  const forbidden = (resource) => mode === "noscope" && ["/v1/charges", "/v1/refunds"].includes(resource);
  if (forbidden(path)) return json(res, 403, { error: { type: "invalid_request_error", code: "permission_error", message: "This API key does not have the required permissions" } });

  const sorted = (xs) => [...xs].sort((a, b) => b.created - a.created);
  if (path === "/v1/account") return json(res, 200, ACCOUNT);
  if (path === "/v1/balance") return json(res, 200, { object: "balance", available: [{ amount: 12345, currency: "usd" }], pending: [] });
  if (path === "/v1/balance_transactions") {
    const source = q.get("source");
    let items = sorted(source ? [...transactions, ...lateTransactions] : transactions);
    const gte = q.get("created[gte]");
    if (gte) items = items.filter((t) => t.created >= Number(gte));
    if (source) items = items.filter((t) => t.source === source);
    if (expand.includes("data.source")) items = items.map((t) => ({ ...t, source: t.source ? (sourcesById[t.source] ?? t.source) : null }));
    return json(res, 200, stripeList(items, q, path));
  }
  const one = path.match(/^\/v1\/balance_transactions\/(txn_[\w]+)$/);
  if (one) {
    const t = [...transactions, ...lateTransactions].find((x) => x.id === one[1]);
    if (!t) return json(res, 404, { error: { type: "invalid_request_error", message: "No such balance transaction" } });
    return json(res, 200, expand.includes("source") ? { ...t, source: t.source ? (sourcesById[t.source] ?? t.source) : null } : t);
  }
  if (path === "/v1/charges") {
    const pi = q.get("payment_intent");
    let items = sorted(pi ? [...charges, lateCharge] : charges);
    if (pi) items = items.filter((c) => c.payment_intent === pi);
    return json(res, 200, stripeList(items, q, path));
  }
  const oneCharge = path.match(/^\/v1\/charges\/(ch_[\w]+)$/);
  if (oneCharge) {
    const c = sourcesById[oneCharge[1]];
    return c ? json(res, 200, c) : json(res, 404, { error: { type: "invalid_request_error", message: "No such charge" } });
  }
  if (path === "/v1/refunds") {
    let items = [refund];
    const ch = q.get("charge");
    if (ch) items = items.filter((r) => r.charge === ch);
    return json(res, 200, stripeList(items, q, path));
  }
  if (path === "/v1/disputes") {
    let items = [dispute];
    const ch = q.get("charge");
    if (ch) items = items.filter((d) => d.charge === ch);
    return json(res, 200, stripeList(items, q, path));
  }
  if (path === "/v1/payouts") return json(res, 200, stripeList([{ object: "payout", id: "po_1", amount: 31000, currency: "usd", created: daysAgo(2), arrival_date: daysAgo(1), status: "paid", livemode: true }], q, path));
  if (path === "/v1/customers") return json(res, 200, stripeList([{ object: "customer", id: "cus_a", email: "a@example.com", created: daysAgo(70) }], q, path));
  if (path === "/v1/subscriptions") return json(res, 200, stripeList(sorted(subscriptions), q, path));
  if (path === "/v1/products") return json(res, 200, stripeList(products, q, path));
  if (path === "/v1/prices") return json(res, 200, stripeList([priceM, priceY], q, path));
  if (path === "/v1/invoices") return json(res, 200, stripeList(sorted(Object.values(invoices)), q, path));
  if (path === "/v1/invoice_payments") {
    let items = sorted(invoicePayments);
    const gte = q.get("created[gte]");
    if (gte) items = items.filter((t) => t.created >= Number(gte));
    const inv = q.get("invoice");
    if (inv) items = items.filter((p) => p.invoice === inv);
    const pi = q.get("payment[payment_intent]");
    if (pi) items = items.filter((p) => p.payment.payment_intent === pi);
    if (expand.includes("data.invoice")) items = items.map((p) => ({ ...p, invoice: invoices[p.invoice] ?? p.invoice }));
    return json(res, 200, stripeList(items, q, path));
  }
  return json(res, 404, { error: { type: "invalid_request_error", message: `Unknown mock path ${path}` } });
}

/* -------------------------------- RevenueCat -------------------------------- */

const RC_KEYS = { rc_mock_full: "full", rc_mock_nowebhook: "nowebhook", rc_mock_noapps: "noapps", rc_mock_quiet: "quiet" };
// `rc_mock_flaky_<id>` works like the quiet key until POST /__mock/revoke?key=… rejects it (UF-37's sync error).
const FLAKY = /^rc_mock_flaky_[A-Za-z0-9]+$/;
const revokedKeys = new Set();
function rcMode(token) {
  if (revokedKeys.has(token)) return undefined;
  return RC_KEYS[token] ?? (FLAKY.test(token) ? "quiet" : undefined) ?? oauth.rcTokens.get(token);
}
const rcProject = { object: "project", id: "proj_mock", name: "Habit Apps", created_at: ms(daysAgo(400)) };
const rcApps = [
  { object: "app", id: "app_ios", name: "Habit", type: "app_store", project_id: "proj_mock", created_at: ms(daysAgo(400)), app_store: { bundle_id: "com.studio.habit", app_store_connect_api_key_configured: true, subscription_key_configured: true } },
  { object: "app", id: "app_stripe", name: "Habit Web", type: "stripe", project_id: "proj_mock", created_at: ms(daysAgo(300)), stripe: { stripe_account_id: "acct_mock1" } },
];
const rcCustomers = ["cust_1", "cust_2", "cust_3"].map((id, i) => ({ object: "customer", id, project_id: "proj_mock", first_seen_at: ms(daysAgo(80 - i)) }));

function rcEvent(id, type, body) {
  const base = { id, type, app_id: body.app_id ?? "app_ios", app_user_id: body.app_user_id ?? "user", original_app_user_id: body.app_user_id ?? "user", aliases: [], environment: "PRODUCTION", store: "APP_STORE", country_code: "US", period_type: "NORMAL", entitlement_ids: ["pro"], presented_offering_id: null, is_family_share: false, ...body };
  return { object: "customer.event", id, app_id: base.app_id, type, body: base, created_at: base.event_timestamp_ms, occurred_at: base.event_timestamp_ms };
}
const rcEvents = {
  cust_1: [
    rcEvent("evt_1", "INITIAL_PURCHASE", { app_user_id: "cust_1", product_id: "habit_monthly", price: 4.99, price_in_purchased_currency: 4.99, currency: "USD", commission_percentage: 0.15, tax_percentage: 0, takehome_percentage: 0.85, transaction_id: "tx_1", original_transaction_id: "tx_1", purchased_at_ms: ms(daysAgo(40)), event_timestamp_ms: ms(daysAgo(40)), expiration_at_ms: ms(daysAgo(10)) }),
    rcEvent("evt_2", "RENEWAL", { app_user_id: "cust_1", product_id: "habit_monthly", price: 4.99, price_in_purchased_currency: 4.99, currency: "USD", commission_percentage: 0.15, tax_percentage: 0, transaction_id: "tx_2", original_transaction_id: "tx_1", purchased_at_ms: ms(daysAgo(10)), event_timestamp_ms: ms(daysAgo(10)), expiration_at_ms: ms(now + 20 * 86400), renewal_number: 2 }),
  ],
  cust_2: [
    rcEvent("evt_3", "INITIAL_PURCHASE", { app_user_id: "cust_2", product_id: "habit_monthly", price: 5.49, price_in_purchased_currency: 4.99, currency: "EUR", country_code: "FR", commission_percentage: 0.3, tax_percentage: 0.2, transaction_id: "tx_3", original_transaction_id: "tx_3", purchased_at_ms: ms(daysAgo(25)), event_timestamp_ms: ms(daysAgo(25)), expiration_at_ms: ms(now + 5 * 86400) }),
    rcEvent("evt_4", "CANCELLATION", { app_user_id: "cust_2", product_id: "habit_monthly", price: -5.49, price_in_purchased_currency: -4.99, currency: "EUR", country_code: "FR", commission_percentage: 0.3, tax_percentage: 0.2, transaction_id: "tx_3", original_transaction_id: "tx_3", purchased_at_ms: ms(daysAgo(25)), event_timestamp_ms: ms(daysAgo(5)), cancel_reason: "CUSTOMER_SUPPORT" }),
  ],
  cust_3: [
    rcEvent("evt_5", "INITIAL_PURCHASE", { app_user_id: "cust_3", product_id: "habit_monthly", price: 4.99, price_in_purchased_currency: 4.99, currency: "USD", environment: "SANDBOX", transaction_id: "tx_sb", original_transaction_id: "tx_sb", purchased_at_ms: ms(daysAgo(3)), event_timestamp_ms: ms(daysAgo(3)) }),
    rcEvent("evt_6", "INITIAL_PURCHASE", { app_id: "app_stripe", app_user_id: "cust_3", product_id: "habit_web_monthly", price: 9.99, price_in_purchased_currency: 9.99, currency: "USD", store: "STRIPE", commission_percentage: 0.03, tax_percentage: 0, transaction_id: "tx_s1", original_transaction_id: "tx_s1", purchased_at_ms: ms(daysAgo(7)), event_timestamp_ms: ms(daysAgo(7)) }),
    rcEvent("evt_7", "INITIAL_PURCHASE", { app_user_id: "cust_3", product_id: "habit_yearly", price: 0, price_in_purchased_currency: 0, currency: "USD", period_type: "TRIAL", transaction_id: "tx_tr", original_transaction_id: "tx_tr", purchased_at_ms: ms(daysAgo(2)), event_timestamp_ms: ms(daysAgo(2)) }),
    rcEvent("evt_8", "EXPIRATION", { app_user_id: "cust_3", product_id: "habit_monthly", transaction_id: "tx_old", original_transaction_id: "tx_old", purchased_at_ms: ms(daysAgo(100)), event_timestamp_ms: ms(daysAgo(70)), expiration_reason: "UNSUBSCRIBE" }),
  ],
};
const rcWebhooks = [];

function rcList(items, q, path) {
  const limit = Math.min(Number(q.get("limit") ?? 20), 100, PAGE_CAP);
  let data = items;
  const after = q.get("starting_after");
  if (after) {
    const i = data.findIndex((x) => x.id === after);
    data = i >= 0 ? data.slice(i + 1) : [];
  }
  const page = data.slice(0, limit);
  const last = page[page.length - 1];
  return { object: "list", items: page, url: path, ...(data.length > limit && last ? { next_page: `${path}?starting_after=${last.id}&limit=${limit}` } : {}) };
}

function handleRC(req, res, url, body, raw) {
  const auth = req.headers.authorization ?? "";
  if (url.pathname === "/rc/oauth2/authorize") return rcAuthorize(res, url);
  if (url.pathname === "/rc/oauth2/token") return rcToken(req, res, raw);
  const mode = rcMode(auth.replace("Bearer ", ""));
  if (!mode) return json(res, 401, { type: "authentication_error", message: "Invalid API key", retryable: false });
  const path = url.pathname.replace(/^\/rc\/v2/, "");
  const q = url.searchParams;
  const forbid = () => json(res, 403, { type: "authorization_error", message: "Missing permission", retryable: false });

  if (path === "/projects") return json(res, 200, rcList([rcProject], q, "/v2/projects"));
  if (path === "/projects/proj_mock/apps") return mode === "noapps" ? forbid() : json(res, 200, rcList(rcApps, q, "/v2/projects/proj_mock/apps"));
  if (path === "/projects/proj_mock/customers") return json(res, 200, rcList(mode === "quiet" ? [] : rcCustomers, q, "/v2/projects/proj_mock/customers"));
  const ev = path.match(/^\/projects\/proj_mock\/customers\/([^/]+)\/events$/);
  if (ev) {
    const items = (rcEvents[decodeURIComponent(ev[1])] ?? []).filter((e) => !q.get("environment") || e.body.environment.toLowerCase() === q.get("environment"));
    return json(res, 200, rcList(items, q, path));
  }
  if (path === "/projects/proj_mock/metrics/overview") {
    return json(res, 200, { object: "overview_metrics", currency: "USD", metrics: [{ object: "overview_metric", id: "mrr", name: "MRR", description: "", unit: "$", period: "P0D", value: 123.45, last_updated_at: ms(now) }, { object: "overview_metric", id: "active_subscriptions", name: "Active Subscriptions", description: "", unit: "#", period: "P0D", value: 42, last_updated_at: ms(now) }] });
  }
  if (path === "/projects/proj_mock/metrics/revenue") return json(res, 200, { object: "revenue_metric", start_date: q.get("start_date"), end_date: q.get("end_date"), currency: "USD", value: 14.97, revenue_type: "revenue" });
  if (path === "/projects/proj_mock/integrations/webhooks") {
    if (req.method === "POST") {
      // OAuth tokens carry read-only scopes: no webhook writes.
      if (mode === "nowebhook" || mode === "oauth") return forbid();
      const created = { object: "webhook_integration", id: `wh_${rcWebhooks.length + 1}`, project_id: "proj_mock", created_at: ms(now), ...body, event_types: body.event_types ?? null, app_id: body.app_id ?? null };
      rcWebhooks.push(created);
      return json(res, 201, created);
    }
    return json(res, 200, rcList(rcWebhooks, q, `/v2${path}`));
  }
  const del = path.match(/^\/projects\/proj_mock\/integrations\/webhooks\/([^/]+)$/);
  if (del && req.method === "DELETE") {
    const i = rcWebhooks.findIndex((w) => w.id === del[1]);
    if (i >= 0) rcWebhooks.splice(i, 1);
    return json(res, 200, { object: "webhook_integration", id: del[1], deleted_at: ms(now) });
  }
  return json(res, 404, { type: "resource_missing", message: `Unknown mock path ${path}`, retryable: false });
}

/* ----------------------------------- OAuth ---------------------------------- */

const oauth = {
  n: 0,
  stripeCodes: new Map(), // code → redirect_uri
  stripeRefresh: new Map(), // refresh token → true
  stripeTokens: new Map(), // access token → data mode
  rcCodes: new Map(), // code → { challenge, redirect_uri }
  rcRefresh: new Map(), // refresh token → access token
  rcTokens: new Map(), // access token → data mode
};

const basicOf = (req) => Buffer.from((req.headers.authorization ?? "").replace(/^Basic /, ""), "base64").toString();
const formOf = (raw) => Object.fromEntries(new URLSearchParams(raw ?? ""));
const redirect = (res, to) => {
  res.writeHead(302, { location: to });
  res.end();
};

/** Stripe Apps install link: consent is automatic, back with a code. */
function stripeAuthorize(res, url) {
  const q = url.searchParams;
  if (q.get("client_id") !== "ca_mock") return json(res, 400, { error: "invalid_client" });
  const back = new URL(q.get("redirect_uri") ?? "");
  const code = `ac_mock_${++oauth.n}`;
  oauth.stripeCodes.set(code, back.toString());
  back.searchParams.set("code", code);
  if (q.get("state")) back.searchParams.set("state", q.get("state"));
  return redirect(res, back.toString());
}

function stripeIssue(res) {
  const n = ++oauth.n;
  const access = `stripe_oauth_access_${n}`;
  const refresh = `stripe_oauth_refresh_${n}`;
  oauth.stripeTokens.set(access, "full");
  oauth.stripeRefresh.set(refresh, true);
  return json(res, 200, { access_token: access, refresh_token: refresh, stripe_user_id: ACCOUNT.id, livemode: true, scope: "stripe_apps", token_type: "bearer", stripe_publishable_key: "pk_live_mock" });
}

function stripeOAuthToken(req, res, raw) {
  if (basicOf(req) !== "sk_test_mock_platform:") return json(res, 401, { error: "invalid_client" });
  const f = formOf(raw);
  if (f.grant_type === "authorization_code") {
    if (!oauth.stripeCodes.has(f.code)) return json(res, 400, { error: "invalid_grant", error_description: "Unknown code" });
    oauth.stripeCodes.delete(f.code);
    return stripeIssue(res);
  }
  if (f.grant_type === "refresh_token") {
    if (!oauth.stripeRefresh.has(f.refresh_token)) return json(res, 400, { error: "invalid_grant" });
    oauth.stripeRefresh.delete(f.refresh_token); // rolled on every use
    return stripeIssue(res);
  }
  return json(res, 400, { error: "unsupported_grant_type" });
}

/** RevenueCat authorize: client, redirect, state and an S256 challenge are required; consent is automatic. */
function rcAuthorize(res, url) {
  const q = url.searchParams;
  if (q.get("client_id") !== "rc_client_mock") return json(res, 400, { error: "invalid_client" });
  if (q.get("response_type") !== "code" || !q.get("state") || !q.get("redirect_uri")) return json(res, 400, { error: "invalid_request" });
  if (q.get("code_challenge") && q.get("code_challenge_method") !== "S256") return json(res, 400, { error: "invalid_request" });
  const back = new URL(q.get("redirect_uri"));
  const code = `rc_code_${++oauth.n}`;
  oauth.rcCodes.set(code, { challenge: q.get("code_challenge"), redirect_uri: q.get("redirect_uri") });
  back.searchParams.set("code", code);
  back.searchParams.set("state", q.get("state"));
  return redirect(res, back.toString());
}

/** First tokens expire at once, so the app's refresh (and RevenueCat's rotation) runs in every flow. */
function rcIssue(res, expiresIn) {
  const n = ++oauth.n;
  const access = `atk_mock_${n}`;
  const refresh = `rtk_mock_${n}`;
  oauth.rcTokens.set(access, "oauth");
  oauth.rcRefresh.set(refresh, access);
  return json(res, 200, { access_token: access, refresh_token: refresh, expires_in: expiresIn, token_type: "Bearer", scope: "project_configuration:projects:read" });
}

function rcToken(req, res, raw) {
  if (basicOf(req) !== "rc_client_mock:rc_secret_mock") return json(res, 401, { error: "invalid_client" });
  const f = formOf(raw);
  if (f.grant_type === "authorization_code") {
    const pending = oauth.rcCodes.get(f.code);
    if (!pending || pending.redirect_uri !== f.redirect_uri) return json(res, 400, { error: "invalid_grant" });
    if (pending.challenge && createHash("sha256").update(f.code_verifier ?? "").digest("base64url") !== pending.challenge) return json(res, 400, { error: "invalid_grant", error_description: "PKCE" });
    oauth.rcCodes.delete(f.code);
    return rcIssue(res, 1);
  }
  if (f.grant_type === "refresh_token") {
    const old = oauth.rcRefresh.get(f.refresh_token);
    if (!old) return json(res, 400, { error: "invalid_grant" });
    // Rotation: both the old access and refresh tokens are revoked.
    oauth.rcRefresh.delete(f.refresh_token);
    oauth.rcTokens.delete(old);
    return rcIssue(res, 3600);
  }
  return json(res, 400, { error: "unsupported_grant_type" });
}

/* ------------------------------------ FX ------------------------------------ */

const RATES = { "EUR>USD": 1.08, "USD>EUR": 0.925925, "GBP>USD": 1.27, "USD>GBP": 0.7874, "EUR>GBP": 0.85, "GBP>EUR": 1.1765, "JPY>USD": 0.0067, "USD>JPY": 150 };

function handleFx(req, res, url) {
  const m = url.pathname.match(/^\/fx\/(\d{4}-\d{2}-\d{2})$/);
  if (!m) return json(res, 404, { message: "not found" });
  const base = url.searchParams.get("base") ?? "EUR";
  const symbols = (url.searchParams.get("symbols") ?? "USD").split(",");
  const rates = {};
  for (const s of symbols) rates[s] = RATES[`${base}>${s}`] ?? 1;
  return json(res, 200, { amount: 1, base, date: m[1], rates });
}

/* --------------------------------- server ----------------------------------- */

function json(res, status, payload) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let body = {};
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
    if (url.pathname === "/health") return json(res, 200, { ok: true });
    if (url.pathname === "/__mock/revoke" && req.method === "POST") {
      revokedKeys.add(url.searchParams.get("key") ?? "");
      return json(res, 200, { revoked: url.searchParams.get("key") });
    }
    if (url.pathname === "/stripe-oauth/authorize") return stripeAuthorize(res, url);
    if (url.pathname.startsWith("/stripe/")) return handleStripe(req, res, url, body, raw);
    if (url.pathname.startsWith("/rc/")) return handleRC(req, res, url, body, raw);
    if (url.pathname.startsWith("/fx/")) return handleFx(req, res, url);
    return json(res, 404, { message: "not found" });
  });
}).listen(PORT, "127.0.0.1", () => console.log(`mock providers on http://127.0.0.1:${PORT}`));
