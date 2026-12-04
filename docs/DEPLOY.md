# Deploy: Vercel + Neon

What the owner does once, in order. Every step that needs an account or a secret is yours; the code is ready for it. Keys and tokens go into Vercel's environment variables, never into the repo.

## 1. Database: Neon

1. Create a Neon project. Pick a region close to your Vercel functions, for example AWS Europe Central (Frankfurt) next to Vercel's `fra1`.
2. Copy two connection strings from **Connect**:
   - **Pooled** (host contains `-pooler`) → `DATABASE_URL`. The app uses `prepare: false`, so PgBouncer's transaction mode works.
   - **Direct** → `DATABASE_URL_UNPOOLED`. Migrations use it (`drizzle.config.ts`).

Installing Neon from the Vercel Marketplace sets both variables for you.

## 2. Email for sign-in links

Any SMTP provider works (Resend, Postmark, Amazon SES, …). Verify your sending domain there, then set:

| Variable | Example |
|---|---|
| `SMTP_HOST` | `smtp.resend.com` |
| `SMTP_PORT` | `465` (TLS) or `587` (STARTTLS) |
| `SMTP_USER` / `SMTP_PASSWORD` | from the provider (Resend: `resend` / an API key) |
| `EMAIL_FROM` | `Ledger <ledger@yourdomain.com>` |

## 3. Vercel project

1. Push this repository to a private GitHub repository and import it in Vercel. `vercel.json` sets the build command: migrations (`drizzle-kit migrate`), then `next build`.
2. Set these environment variables for Production (and Preview if you use it):

| Variable | Value |
|---|---|
| `APP_URL` | `https://your-domain` (no trailing slash). Passkeys belong to its host: pick the final domain before making them |
| `PUBLIC_WEBHOOK_URL` | same as `APP_URL` |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `ENCRYPTION_KEY` | `openssl rand -base64 32`. Keep it forever: stored keys and tokens can only be read with it |
| `CRON_SECRET` | `openssl rand -hex 24` |
| `RUN_JOBS` | `false` (no workers on Vercel: jobs run after the response, backfills in slices) |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | from step 1 |
| SMTP variables | from step 2 |
| `STRIPE_WEBHOOK_SECRET` | from step 5 |
| OAuth variables | from steps 5 and 6 (optional: keys keep working without them) |

3. Deploy, then open `https://your-domain/api/health`. It should answer `{"ok":true,"database":true,"jobs":"inline","cron":true,…}`.

**Cron.** `vercel.json` calls `/api/jobs/run` once a day (04:13 UTC), the most a Hobby plan allows. On Pro, change the schedule to `0 * * * *` for the hourly reconcile, recurring expenses, micro-entreprise alerts and notifications (UF-37: a sync that stopped, a month ready to close, payouts due; each emailed once). On Hobby you can also add an hourly call from any external cron (cron-job.org, for example): `GET https://your-domain/api/jobs/run` with the header `Authorization: Bearer <CRON_SECRET>`.

**Limits on Vercel.** Receipts and invoices up to 4 MB (Vercel refuses request bodies over 4.5 MB). A backfill runs in slices of 4 minutes, each starting the next; the cron resumes any slice chain that broke.

## 4. Sign in

Open `https://your-domain`, sign in with the email link, create the workspace (or start fresh and reconnect your sources; the local database stays on your Mac).

## 5. Stripe OAuth: a Stripe App (UF-02)

Stripe no longer lets new apps use Connect's `read_only` OAuth scope (it is reserved for legacy extensions). Read-only access to an existing account now goes through a Stripe App with OAuth. The restricted key (Settings → Sources → Use a key) keeps working if you skip this step.

1. **Use a separate Stripe account for the app** (a new account under your login, with no payments). Its secret key is the one the server holds for the token exchange, so it should not be your business account's.
2. With the Stripe CLI logged in to that account: `stripe apps create ledger`, then replace the generated `stripe-app.json` with `stripe-app/stripe-app.json` from this repository (read permissions only, `stripe_api_access_type: oauth`) and copy `stripe-app/icon.png` beside it. Replace `YOUR-LEDGER-DOMAIN` with your domain. Then `stripe apps upload`.
3. Dashboard → Apps → Ledger → **External test** → Get started. Copy:
   - the live-mode OAuth install link → `STRIPE_OAUTH_AUTHORIZE_URL` (until the app is published; the default is the Marketplace link),
   - the app's client id → `STRIPE_APP_CLIENT_ID`,
   - the app account's secret key → `STRIPE_SECRET_KEY`.
4. Webhooks: in the app account's Workbench → Webhooks, add a destination for **events on connected accounts**, URL `https://your-domain/api/webhooks/stripe`, events `charge.succeeded`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `invoice.paid`, `payout.paid`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `account.application.deauthorized`. Its signing secret → `STRIPE_WEBHOOK_SECRET`.
5. Redeploy. Settings → Sources → Connect → Stripe → **Connect Stripe**, approve on Stripe, and you're back with Stripe Syncing, then Connected.

## 6. RevenueCat OAuth (UF-04)

RevenueCat registers OAuth clients by email. Until they do, keys work (Settings → Sources → Use a key, one per project).

Write to support@revenuecat.com asking for an OAuth client:

- Name: Ledger. Client URI: `https://your-domain`.
- Client type: confidential. Token auth method: `client_secret_basic`.
- Redirect URIs: `https://your-domain/api/oauth/revenuecat/callback` and `http://localhost:3000/api/oauth/revenuecat/callback`.
- Scopes (read-only): `project_configuration:projects:read`, `project_configuration:apps:read`, `project_configuration:integrations:read`, `customer_information:customers:read`, `customer_information:subscriptions:read`, `customer_information:purchases:read`, `charts_metrics:overview:read`.

Put the client id and secret in `REVENUECAT_CLIENT_ID` and `REVENUECAT_CLIENT_SECRET`, redeploy, then Settings → Sources → Connect → RevenueCat → **Connect RevenueCat**. Pick the projects; each one shows its webhook URL and Authorization header. The scopes are read-only, so paste both into RevenueCat → Project settings → Integrations → Webhooks.

## Checking UF-02 and UF-04 on the deployed URL

- UF-02: Connect Stripe → consent → back in Sources: Syncing, then Connected; Revenue shows the last 12 months.
- UF-04: Connect RevenueCat → consent → pick projects → URL and header copied into RevenueCat → apps listed; a test event from RevenueCat shows in Revenue within a minute.

Disconnect forgets the key or the OAuth tokens. To remove the app's access on the provider's side too, uninstall Ledger from the Stripe Dashboard's installed apps, and revoke it in RevenueCat → Account → Security → Active OAuth tokens. Neither provider has an API for that, so Delete workspace (Settings → Data) does the same as Disconnect for every source — the RevenueCat webhook it made is removed, every token wiped — and leaves those two clicks to you.

## 7. Team and passkeys

- Settings → Security → **Add** a passkey once you're signed in on the deployed URL (sign in again first if your session is older than a day). The sign-in page then offers **Passkey**, and Reopen, Disconnect and Delete workspace can take it instead of the emailed link.
- Invite a partner from their drawer in Settings → Partners (they see their projects only), an accountant from Settings → Data (everything but Settings, read-only, exports). Invites go by email through the SMTP provider from step 2.
