/**
 * Server-side settings, read once from `process.env` (Next.js loads `.env.local`).
 * Every key the app needs at runtime is checked here so a missing secret fails
 * at startup with its name, never deep inside a request.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(`${name} is not set. Copy .env.example to .env.local and fill it in.`);
  }
  return value.trim();
}

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : fallback;
}

function base64Key(name: string): Buffer {
  const raw = required(name);
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(`${name} must be 32 bytes, base64 encoded (openssl rand -base64 32).`);
  }
  return key;
}

export const env = {
  appUrl: optional("APP_URL", "http://localhost:3000"),
  authSecret: required("AUTH_SECRET"),
  encryptionKey: base64Key("ENCRYPTION_KEY"),
  databaseUrl: required("DATABASE_URL"),
  smtp: {
    host: optional("SMTP_HOST", "localhost"),
    port: Number(optional("SMTP_PORT", "1025")),
    from: optional("EMAIL_FROM", "ledger@localhost"),
  },
  /** Public HTTPS base for provider webhooks (a tunnel locally). Falls back to APP_URL. */
  publicWebhookUrl: optional("PUBLIC_WEBHOOK_URL", optional("APP_URL", "http://localhost:3000")).replace(/\/$/, ""),
  stripe: {
    apiBase: optional("STRIPE_API_BASE", "https://api.stripe.com").replace(/\/$/, ""),
    /** Signing secret printed by `stripe listen`; per-connection secrets take precedence. */
    webhookSecret: optional("STRIPE_WEBHOOK_SECRET", ""),
    /** Development only: keep test-mode objects (livemode=false). SPEC.md ignores them. */
    allowTestMode: optional("ALLOW_STRIPE_TEST_MODE", "") === "true",
  },
  revenuecat: {
    apiBase: optional("REVENUECAT_API_BASE", "https://api.revenuecat.com/v2").replace(/\/$/, ""),
  },
  /**
   * OAuth (Milestone 7). Stripe: a Stripe App with OAuth (Connect's read_only
   * scope is for legacy extensions only); its client id, and the developer
   * account's secret key for the token exchange. RevenueCat: a confidential
   * OAuth client registered with RevenueCat. Unset: only "Use a key" is offered.
   */
  oauth: {
    stripe: {
      clientId: optional("STRIPE_APP_CLIENT_ID", ""),
      secretKey: optional("STRIPE_SECRET_KEY", ""),
      /** The install link; the Stripe dashboard's External test tab gives a test one. */
      authorizeUrl: optional("STRIPE_OAUTH_AUTHORIZE_URL", "https://marketplace.stripe.com/oauth/v2/authorize"),
    },
    revenuecat: {
      clientId: optional("REVENUECAT_CLIENT_ID", ""),
      clientSecret: optional("REVENUECAT_CLIENT_SECRET", ""),
    },
  },
  fx: {
    apiBase: optional("FX_API_BASE", "https://api.frankfurter.dev/v1").replace(/\/$/, ""),
  },
  /** Background jobs run inside the Next.js server process unless this is "false". */
  runJobs: optional("RUN_JOBS", "true") !== "false",
  /** Bearer secret for /api/jobs/run (Vercel Cron sends it). Unset: the endpoint is off. */
  cronSecret: optional("CRON_SECRET", ""),
  isProduction: process.env.NODE_ENV === "production",
} as const;
