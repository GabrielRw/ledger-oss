import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Auth tables. Shape required by Better Auth (property names are the  */
/* field names it expects; columns are snake_case).                    */
/* ------------------------------------------------------------------ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

/** Passkeys (PLT-1), as Better Auth's passkey plugin stores them. */
export const passkey = pgTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: boolean("backed_up").notNull(),
    transports: text("transports"),
    createdAt: timestamp("created_at", { withTimezone: true }),
    aaguid: text("aaguid"),
  },
  (t) => [index("passkey_user_id_idx").on(t.userId), index("passkey_credential_id_idx").on(t.credentialID)],
);

/* ------------------------------------------------------------------ */
/* Workspace. SPEC.md → Data model.                                    */
/* ------------------------------------------------------------------ */

export const revenueBasis = pgEnum("revenue_basis", ["earned", "cash"]);
export const regime = pgEnum("regime", ["company", "micro_fr"]);
export const declareEvery = pgEnum("declare_every", ["month", "quarter"]);
export const membershipRole = pgEnum("membership_role", ["owner", "cofounder", "accountant"]);
/** SPEC.md → Money logic: how a shared expense is split across projects. */
export const sharedAllocation = pgEnum("shared_allocation", ["even", "by_revenue", "custom", "owner_pays"]);
export const cadence = pgEnum("cadence", ["monthly", "yearly"]);
/** Micro-entreprise activity (SPEC.md → Micro-entreprise mode): it sets the contribution rates. */
export const activity = pgEnum("activity", ["services_bnc", "services_bic", "sales_bic"]);
/** What counts as received for a store sale: what the store pays (proceeds) or what the customer paid. */
export const storeAmount = pgEnum("store_amount", ["proceeds", "price"]);
/** When a Stripe sale counts as received: on the charge date, or when its payout lands. */
export const stripeReceived = pgEnum("stripe_received", ["charge", "payout"]);

/** Postgres `bytea` (receipts, payout proofs). postgres-js reads and writes Buffers. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const workspace = pgTable("workspace", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  baseCurrency: text("base_currency").notNull(), // ISO 4217, e.g. "EUR"
  timezone: text("timezone").notNull(), // IANA, e.g. "Europe/Paris"
  locale: text("locale").notNull().default("en-US"), // DESIGN.md §8 Formats
  revenueBasis: revenueBasis("revenue_basis").notNull().default("earned"),
  regime: regime("regime").notNull().default("company"),
  declareEvery: declareEvery("declare_every").notNull().default("month"),
  /** Default split for new shared expenses (Expenses → Add). */
  sharedAllocation: sharedAllocation("shared_allocation").notNull().default("even"),
  /* Micro-entreprise mode (UF-39). Rates and thresholds live in `tax_rate`, with valid-from dates. */
  activity: activity("activity").notNull().default("services_bnc"),
  versementLiberatoire: boolean("versement_liberatoire").notNull().default(false),
  /** ACRE: reduced contribution rates (kind "acre" in `tax_rate`) until this day. Null = no ACRE. */
  acreUntil: date("acre_until"),
  storeAmount: storeAmount("store_amount").notNull().default("proceeds"),
  stripeReceived: stripeReceived("stripe_received").notNull().default("charge"),
  /** The year whose rates the owner confirmed on urssaf.fr (UF-44). */
  ratesConfirmedYear: integer("rates_confirmed_year"),
  /** The day micro mode was first turned on: declarations start with the first period still due then. */
  microSince: date("micro_since"),
  /** Alerts and reminders already sent, so each goes once: "2026:revenue_cap:80", "2026-09:reminder". */
  alertsSent: jsonb("alerts_sent").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const membership = pgTable(
  "membership",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("membership_user_workspace_idx").on(t.userId, t.workspaceId),
    index("membership_workspace_id_idx").on(t.workspaceId),
  ],
);

export type Workspace = typeof workspace.$inferSelect;
export type Membership = typeof membership.$inferSelect;

/**
 * An invitation to a workspace (UF-32): a partner (role `cofounder`, linked to
 * their partner record) or an accountant. The token goes by email and is
 * stored hashed; it works once, for 7 days, for that email address.
 */
export const invite = pgTable(
  "invite",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    role: membershipRole("role").notNull(),
    partnerId: uuid("partner_id"),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedBy: text("invited_by").references(() => user.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: text("accepted_by").references(() => user.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("invite_workspace_idx").on(t.workspaceId)],
);
export type Invite = typeof invite.$inferSelect;
export type User = typeof user.$inferSelect;

/* ------------------------------------------------------------------ */
/* Projects, connections, sources, ledger entries. SPEC.md → Data model */
/* ------------------------------------------------------------------ */

export const provider = pgEnum("provider", ["stripe", "revenuecat"]);
export const authKind = pgEnum("auth_kind", ["key", "oauth"]);
export const connectionStatus = pgEnum("connection_status", ["connected", "syncing", "error", "expired"]);
export const sourceKind = pgEnum("source_kind", ["stripe_account", "stripe_product", "rc_project", "rc_app"]);
export const entryType = pgEnum("entry_type", ["sale", "renewal", "refund", "dispute", "dispute_won", "fee", "adjustment"]);
export const entryStatus = pgEnum("entry_status", ["succeeded", "refunded", "disputed", "pending", "failed"]);
export const lossRule = pgEnum("loss_rule", ["carry_forward", "share_losses", "owner_absorbs"]);
export const stripeSalesFrom = pgEnum("stripe_sales_from", ["stripe", "revenuecat"]);
export const syncKind = pgEnum("sync_kind", ["backfill", "reconcile"]);
export const syncStatus = pgEnum("sync_status", ["queued", "running", "done", "failed"]);

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: text("icon"),
    startDate: date("start_date").notNull(),
    activity: activity("activity"), // null = workspace default
    lossRule: lossRule("loss_rule").notNull().default("carry_forward"),
    reimburseFirst: boolean("reimburse_first").notNull().default(false),
    /** Where sales that RevenueCat also reports for Stripe or Web Billing are counted from. */
    stripeSalesFrom: stripeSalesFrom("stripe_sales_from").notNull().default("stripe"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_workspace_id_idx").on(t.workspaceId)],
);

/**
 * An OAuth authorization (Milestone 7): one Stripe App install, or one
 * RevenueCat consent covering the projects picked. Access tokens last an
 * hour and are refreshed here, once, for every connection that uses them.
 */
export const oauthGrant = pgTable(
  "oauth_grant",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    provider: provider("provider").notNull(),
    /** Stripe account id (acct_…) the install is for; null for RevenueCat. */
    subject: text("subject"),
    scope: text("scope").notNull().default(""),
    /** AES-256-GCM, like keys. Emptied when the grant is revoked. */
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc").notNull(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
    livemode: boolean("livemode").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("oauth_grant_workspace_idx").on(t.workspaceId)],
);

/** A sign-in to a provider in flight: the state we sent (hashed), and the PKCE verifier. Single use, 10 minutes. */
export const oauthState = pgTable("oauth_state", {
  stateHash: text("state_hash").primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspace.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  provider: provider("provider").notNull(),
  codeVerifierEnc: text("code_verifier_enc"),
  /** Reconnect: the connection the new grant replaces the old one on. */
  connectionId: uuid("connection_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const connection = pgTable(
  "connection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    provider: provider("provider").notNull(),
    /** Stripe account id (acct_…) or RevenueCat project id (proj…). */
    externalAccountId: text("external_account_id").notNull(),
    label: text("label").notNull(),
    auth: authKind("auth").notNull(),
    /** AES-256-GCM: restricted key or API v2 key. Empty for OAuth (see grantId) and once disconnected. Never leaves the server. */
    tokenEnc: text("token_enc").notNull(),
    /** OAuth connections: the grant whose access token they use. */
    grantId: uuid("grant_id").references(() => oauthGrant.id, { onDelete: "set null" }),
    /** AES-256-GCM: Stripe signing secret (whsec_…) or RevenueCat HMAC signing secret. */
    webhookSecretEnc: text("webhook_secret_enc"),
    /** AES-256-GCM: the Authorization header value RevenueCat sends us. */
    webhookAuthEnc: text("webhook_auth_enc"),
    /** Id of the webhook integration created through the provider's API, when it could be. */
    webhookExternalId: text("webhook_external_id"),
    status: connectionStatus("status").notNull().default("syncing"),
    statusMessage: text("status_message"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    livemode: boolean("livemode").notNull().default(true),
    /** Provider-side figures kept for cards: RevenueCat overview metrics, Stripe balance. */
    metrics: jsonb("metrics").$type<Record<string, unknown>>(),
    /** RevenueCat: the day Apple's Small Business Program took effect (YYYY-MM-DD). App Store sales from it pay 15%, not 30%. */
    appleSmallBusinessSince: date("apple_small_business_since", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("connection_workspace_provider_account_idx").on(t.workspaceId, t.provider, t.externalAccountId)],
);

export const source = pgTable(
  "source",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    kind: sourceKind("kind").notNull(),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    /** Provider details: app type and bundle id, Stripe account behind a RevenueCat app, … */
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("source_connection_kind_external_idx").on(t.connectionId, t.kind, t.externalId),
    index("source_project_id_idx").on(t.projectId),
  ],
);

/** One row per money event. Amounts are minor units of `currency`; `*Base` are in the workspace base currency. */
export const entry = pgTable(
  "entry",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => source.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    /** Provider id of the event: Stripe balance transaction, RevenueCat event id. */
    externalId: text("external_id").notNull(),
    /** The provider object the money belongs to: charge, refund, dispute, store transaction. */
    relatedExternalId: text("related_external_id"),
    type: entryType("type").notNull(),
    status: entryStatus("status").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    currency: text("currency").notNull(),
    gross: bigint("gross", { mode: "bigint" }).notNull(),
    fee: bigint("fee", { mode: "bigint" }).notNull().default(sql`0`),
    tax: bigint("tax", { mode: "bigint" }).notNull().default(sql`0`),
    net: bigint("net", { mode: "bigint" }).notNull(),
    /** Daily rate from `currency` to the base currency on the entry date; null when they match. */
    fxRate: numeric("fx_rate", { precision: 20, scale: 10 }),
    grossBase: bigint("gross_base", { mode: "bigint" }).notNull(),
    feeBase: bigint("fee_base", { mode: "bigint" }).notNull().default(sql`0`),
    taxBase: bigint("tax_base", { mode: "bigint" }).notNull().default(sql`0`),
    netBase: bigint("net_base", { mode: "bigint" }).notNull(),
    /** Original purchase currency and amount when the provider settled in another currency. */
    originalCurrency: text("original_currency"),
    originalGross: bigint("original_gross", { mode: "bigint" }),
    description: text("description"),
    customer: text("customer"),
    productId: text("product_id"),
    store: text("store"),
    environment: text("environment"),
    note: text("note"),
    /** The service period a subscription sale pays for (RevenueCat purchase → expiration), for MRR. */
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
    /**
     * UF-27: an entry that arrived after its month was closed counts from the
     * start of the next open month instead (an Adjustment); `adjustedFrom` keeps
     * the month it belongs to ("2025-09"). Null for everything else.
     */
    countsAt: timestamp("counts_at", { withTimezone: true }),
    adjustedFrom: text("adjusted_from"),
    /** Micro mode: the store payment (Apple, Google) this sale or refund was paid with (UF-40). */
    paymentId: uuid("payment_id"),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("entry_connection_external_idx").on(t.connectionId, t.externalId),
    index("entry_workspace_occurred_idx").on(t.workspaceId, t.occurredAt),
    index("entry_project_occurred_idx").on(t.projectId, t.occurredAt),
    index("entry_related_idx").on(t.connectionId, t.relatedExternalId),
  ],
);

/** Provider subscriptions, for MRR. Amount is per billing interval in `currency`. */
export const subscription = pgTable(
  "subscription",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").references(() => source.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    externalId: text("external_id").notNull(),
    status: text("status").notNull(),
    currency: text("currency").notNull(),
    amount: bigint("amount", { mode: "bigint" }).notNull(),
    interval: text("interval").notNull(), // day, week, month, year
    intervalCount: integer("interval_count").notNull().default(1),
    /** Monthly recurring revenue in minor units of `currency`, normalised from the interval. */
    mrr: bigint("mrr", { mode: "bigint" }).notNull(),
    customer: text("customer"),
    productId: text("product_id"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    /** When it started billing, when a trial ends (no MRR before), when it ended (no MRR after). */
    startedAt: timestamp("started_at", { withTimezone: true }),
    trialEnd: timestamp("trial_end", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("subscription_connection_external_idx").on(t.connectionId, t.externalId)],
);

/** Every webhook delivery, verified or not: the idempotency ledger and the audit trail for ingest. */
export const webhookEvent = pgTable(
  "webhook_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    provider: provider("provider").notNull(),
    externalId: text("external_id").notNull(),
    type: text("type").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    outcome: text("outcome"), // processed · ignored · error
    error: text("error"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  },
  (t) => [uniqueIndex("webhook_event_connection_external_idx").on(t.connectionId, t.externalId)],
);

/** Backfills and reconciles, with progress for the Sources page. */
export const syncRun = pgTable(
  "sync_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => connection.id, { onDelete: "cascade" }),
    kind: syncKind("kind").notNull(),
    status: syncStatus("status").notNull().default("queued"),
    progress: jsonb("progress").$type<{ step: string; done: number; total: number | null }>(),
    /** Where a backfill stopped, so a time-limited run (serverless) picks up from there. */
    cursor: jsonb("cursor").$type<Record<string, unknown>>(),
    /** Last sign of life, for finding a run that a time limit cut short. */
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sync_run_connection_idx").on(t.connectionId, t.createdAt)],
);

/** Daily rates: 1 `base` = `rate` `quote` on `date` (ECB via Frankfurter). */
export const fxRate = pgTable(
  "fx_rate",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    date: date("date").notNull(),
    base: text("base").notNull(),
    quote: text("quote").notNull(),
    rate: numeric("rate", { precision: 20, scale: 10 }).notNull(),
    /** The ECB day the rate comes from (a weekend resolves to the Friday). */
    rateDate: date("rate_date").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("fx_rate_date_pair_idx").on(t.date, t.base, t.quote)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    target: text("target").notNull(),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_workspace_at_idx").on(t.workspaceId, t.at)],
);

/* ------------------------------------------------------------------ */
/* Partners and expenses. SPEC.md → Data model, Money logic.           */
/* ------------------------------------------------------------------ */

/** Someone who gets a share of one or more projects. May never log in. */
export const partner = pgTable(
  "partner",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    /** Their own proportional rate in percent ("32"): social contributions and the like on what they're paid. For "{partner} keeps" only. */
    taxRate: text("tax_rate"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("partner_workspace_id_idx").on(t.workspaceId)],
);

/** Uploaded files (expense receipts, payout proofs), kept with the data they prove. */
export const file = pgTable(
  "file",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("file_workspace_id_idx").on(t.workspaceId)],
);

/** Template a recurring expense posts from (UF-23). Amortized yearly ones post a twelfth each month. */
export const recurringExpense = pgTable(
  "recurring_expense",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    shared: boolean("shared").notNull().default(false),
    allocation: sharedAllocation("allocation"),
    allocationCustom: jsonb("allocation_custom").$type<Record<string, string>>(),
    amount: bigint("amount", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull(),
    vendor: text("vendor").notNull(),
    category: text("category"),
    note: text("note"),
    paidByPartnerId: uuid("paid_by_partner_id").references(() => partner.id, { onDelete: "set null" }),
    cadence: cadence("cadence").notNull(),
    amortize: boolean("amortize").notNull().default(false),
    startDate: date("start_date").notNull(),
    /** The next date it posts on. Advances after each posting. */
    nextDate: date("next_date").notNull(),
    endDate: date("end_date"),
    /** Postings so far: picks which twelfth carries the rounding cents. */
    posted: integer("posted").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("recurring_expense_due_idx").on(t.active, t.nextDate)],
);

/**
 * An expense (UF-22). Assigned to a project, Shared across projects, or
 * Unassigned (imported, waiting for a decision). Amounts are minor units of
 * `currency`; `amountBase` is converted at the expense date's rate.
 */
export const expense = pgTable(
  "expense",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    shared: boolean("shared").notNull().default(false),
    /** Shared only. Null falls back to the workspace default. */
    allocation: sharedAllocation("allocation"),
    /** Custom %: project id → percent as a decimal string ("60", "33.34"). */
    allocationCustom: jsonb("allocation_custom").$type<Record<string, string>>(),
    date: date("date").notNull(),
    amount: bigint("amount", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull(),
    fxRate: numeric("fx_rate", { precision: 20, scale: 10 }),
    amountBase: bigint("amount_base", { mode: "bigint" }).notNull(),
    vendor: text("vendor").notNull(),
    category: text("category"),
    note: text("note"),
    /** Null = paid by the business. A partner who paid personally can be reimbursed first. */
    paidByPartnerId: uuid("paid_by_partner_id").references(() => partner.id, { onDelete: "set null" }),
    recurringId: uuid("recurring_id").references(() => recurringExpense.id, { onDelete: "set null" }),
    receiptId: uuid("receipt_id").references(() => file.id, { onDelete: "set null" }),
    /** CSV imports: a fingerprint of the bank row, so importing the same file twice adds nothing. */
    importRef: text("import_ref"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("expense_workspace_date_idx").on(t.workspaceId, t.date),
    index("expense_project_date_idx").on(t.projectId, t.date),
    uniqueIndex("expense_import_ref_idx").on(t.workspaceId, t.importRef),
  ],
);

/** Vendor → project and category, applied on import (UF-24) and saved from its preview. */
export const expenseRule = pgTable(
  "expense_rule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** Lower-case text the vendor contains. */
    match: text("match").notNull(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "cascade" }),
    shared: boolean("shared").notNull().default(false),
    category: text("category"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("expense_rule_match_idx").on(t.workspaceId, t.match)],
);

export type Partner = typeof partner.$inferSelect;
export type Expense = typeof expense.$inferSelect;
export type NewExpense = typeof expense.$inferInsert;
export type RecurringExpense = typeof recurringExpense.$inferSelect;
export type ExpenseRule = typeof expenseRule.$inferSelect;

export type Project = typeof project.$inferSelect;
export type Connection = typeof connection.$inferSelect;
export type OauthGrant = typeof oauthGrant.$inferSelect;
export type Source = typeof source.$inferSelect;
export type Entry = typeof entry.$inferSelect;
export type NewEntry = typeof entry.$inferInsert;
export type Subscription = typeof subscription.$inferSelect;
export type NewSubscription = typeof subscription.$inferInsert;
export type SyncRun = typeof syncRun.$inferSelect;

/* ------------------------------------------------------------------ */
/* Splits, month close, payouts, statements. SPEC.md → Split engine,   */
/* Data model `split_rule`, `period`, `allocation`, `payout`.          */
/* ------------------------------------------------------------------ */

export const ruleType = pgEnum("rule_type", ["percent", "formula"]);
export const ruleBasis = pgEnum("rule_basis", ["profit", "net", "gross"]);
export const periodStatus = pgEnum("period_status", ["open", "closed"]);

/** A partner on a project's Split, in order (UF-12). Listed at $0 until a rule gives them a share. */
export const projectPartner = pgTable(
  "project_partner",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => partner.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("project_partner_idx").on(t.projectId, t.partnerId)],
);

/**
 * One version of a partner's rule on a project (UF-13 to UF-15). A change
 * adds a version from its Effective from month; earlier months keep theirs.
 * Percent rules keep basis and percent (a decimal string); formula rules the text.
 */
export const splitRule = pgTable(
  "split_rule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => partner.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    type: ruleType("type").notNull(),
    basis: ruleBasis("basis"),
    percent: text("percent"),
    formula: text("formula"),
    /** "YYYY-MM". */
    effectiveFrom: text("effective_from").notNull(),
    effectiveTo: text("effective_to"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("split_rule_project_idx").on(t.projectId, t.partnerId)],
);

/**
 * A month of the workspace (UF-26): Open until closed, then locked. Closed
 * months keep the workspace totals they closed with; per-project numbers and
 * allocations sit in `period` and `allocation`.
 */
export const monthClose = pgTable(
  "month_close",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** "YYYY-MM". */
    month: text("month").notNull(),
    status: periodStatus("status").notNull().default("open"),
    /** Workspace figures at close, minor units as strings. */
    totals: jsonb("totals").$type<Record<string, string>>(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by").references(() => user.id, { onDelete: "set null" }),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("month_close_idx").on(t.workspaceId, t.month)],
);

/** A project's month as it closed: figures, engine result and carried state (strings for bigints). */
export const period = pgTable(
  "period",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    status: periodStatus("status").notNull().default("open"),
    totals: jsonb("totals").$type<Record<string, unknown>>(),
    state: jsonb("state").$type<Record<string, unknown>>(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("period_project_month_idx").on(t.projectId, t.month), index("period_workspace_month_idx").on(t.workspaceId, t.month)],
);

/** What a partner got in a closed month, with the rule that ran (the snapshot). */
export const allocation = pgTable(
  "allocation",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    periodId: uuid("period_id")
      .notNull()
      .references(() => period.id, { onDelete: "cascade" }),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => partner.id, { onDelete: "cascade" }),
    share: bigint("share", { mode: "bigint" }).notNull(),
    reimbursement: bigint("reimbursement", { mode: "bigint" }).notNull().default(sql`0`),
    total: bigint("total", { mode: "bigint" }).notNull(),
    ruleSnapshot: jsonb("rule_snapshot").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("allocation_period_idx").on(t.periodId), index("allocation_partner_idx").on(t.workspaceId, t.partnerId)],
);

/** Money paid to a partner outside the app (UF-29). The app records it; it never moves money. */
export const payout = pgTable(
  "payout",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => partner.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    /** The month it pays for ("YYYY-MM"). */
    period: text("period"),
    amount: bigint("amount", { mode: "bigint" }).notNull(),
    currency: text("currency").notNull(),
    paidAt: date("paid_at").notNull(),
    method: text("method"),
    note: text("note"),
    proofId: uuid("proof_id").references(() => file.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payout_partner_idx").on(t.workspaceId, t.partnerId)],
);

/**
 * A partner's statement link for a month (UF-30). The token is looked up by
 * its hash and kept encrypted so Copy link can show it again; Revoke ends it.
 */
export const statementLink = pgTable(
  "statement_link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => partner.id, { onDelete: "cascade" }),
    month: text("month").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenEnc: text("token_enc").notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("statement_link_partner_month_idx").on(t.partnerId, t.month)],
);

/**
 * Step-up sign-in for sensitive actions (reopen a month, disconnect, delete):
 * a one-time link to the owner's email; once used, the session may act for ten minutes.
 */
export const reauth = pgTable(
  "reauth",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** Where to go back after the link: a path inside the app. */
    returnTo: text("return_to").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    elevatedUntil: timestamp("elevated_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("reauth_session_idx").on(t.sessionId)],
);

export type ProjectPartner = typeof projectPartner.$inferSelect;
export type SplitRule = typeof splitRule.$inferSelect;
export type MonthClose = typeof monthClose.$inferSelect;
export type Period = typeof period.$inferSelect;
export type Allocation = typeof allocation.$inferSelect;
export type Payout = typeof payout.$inferSelect;
export type StatementLink = typeof statementLink.$inferSelect;

/* ------------------------------------------------------------------ */
/* Micro-entreprise (France). SPEC.md → Micro-entreprise mode.          */
/* ------------------------------------------------------------------ */

export const taxKind = pgEnum("tax_kind", ["contribution", "versement_liberatoire", "cfp", "acre", "revenue_cap", "vat_threshold"]);

/**
 * Rates (percent, as decimal text: "26.1") and thresholds (euros: "83600"),
 * each valid from a day until a later row replaces it (UF-39, UF-44). Scope is
 * the activity for rates, "services" or "sales" for thresholds.
 */
export const taxRate = pgTable(
  "tax_rate",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    kind: taxKind("kind").notNull(),
    scope: text("scope").notNull(),
    value: text("value").notNull(),
    validFrom: date("valid_from").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tax_rate_idx").on(t.workspaceId, t.kind, t.scope, t.validFrom)],
);

/**
 * A store payment (UF-40): what Apple (or Google) pays for a fiscal month,
 * estimated from the sales, then marked received with the bank amount and day.
 */
export const storePayment = pgTable(
  "store_payment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    store: text("store").notNull(),
    /** The store's month: Apple fiscal "2026-09", Google calendar "2026-09". */
    period: text("period").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    expectedOn: date("expected_on").notNull(),
    /** Base currency, from the sales' proceeds. */
    expectedAmount: bigint("expected_amount", { mode: "bigint" }).notNull(),
    receivedOn: date("received_on"),
    receivedAmount: bigint("received_amount", { mode: "bigint" }),
    receivedBy: text("received_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("store_payment_idx").on(t.workspaceId, t.store, t.period)],
);

/** A declaration to URSSAF (UF-41): the period, what it said per activity, when it was declared and what was paid. */
export const declaration = pgTable(
  "declaration",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    /** "2026-09" monthly, "2026-Q3" quarterly. */
    period: text("period").notNull(),
    dueOn: date("due_on").notNull(),
    /** Per activity, minor units as strings: [{ activity, received, contributions }]. */
    lines: jsonb("lines").$type<{ activity: string; received: string; contributions: string }[]>().notNull(),
    declaredAt: timestamp("declared_at", { withTimezone: true }).notNull(),
    paid: bigint("paid", { mode: "bigint" }).notNull(),
    declaredBy: text("declared_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("declaration_period_idx").on(t.workspaceId, t.period)],
);

export type TaxRate = typeof taxRate.$inferSelect;
export type StorePayment = typeof storePayment.$inferSelect;
export type Declaration = typeof declaration.$inferSelect;
