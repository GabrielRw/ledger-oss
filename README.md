# Ledger

What each product earned, what it cost, and what each partner is owed, every month, to the cent.

Ledger is a self-hosted dashboard for indie developers who sell through Stripe and the App Store or Google Play (via RevenueCat). It pulls every sale, refund and fee, adds your expenses, and splits profit with cofounders using rules you write as formulas, with month close, payouts and PDF statements. It also has a French micro-entreprise mode (URSSAF contributions, declarations, revenue caps), in English or French.

Read-only access to Stripe and RevenueCat: it never moves money. Your data stays in your own Postgres database.

Licensed under the [GNU AGPL-3.0](LICENSE): you can use, change and self-host it freely; if you run a modified version as a service for others, you must publish your changes under the same license.

Rules and build order live in `CLAUDE.md`; what to build in `docs/`.

| File | Holds |
|---|---|
| CLAUDE.md | Rules, build order (Milestones 0–8), local setup |
| docs/SPEC.md | What to build |
| docs/DESIGN.md | How it looks and every UI word |
| docs/FLOWS.md | 45 user flows = Playwright tests |
| docs/BOARD.md | 80 features with milestone and status |
| docker-compose.yml | Postgres + Mailpit for local dev |
| .env.example | Settings to copy into .env.local |

## Run it

Needs Node.js 22+ and Docker Desktop. The Stripe CLI and a tunnel (cloudflared or ngrok) are optional: they bring webhooks to your laptop; without them the hourly reconcile still keeps the ledger current.

```sh
docker compose up -d                 # Postgres on 5432, Mailpit on http://localhost:8025
cp .env.example .env.local           # then fill AUTH_SECRET and ENCRYPTION_KEY: openssl rand -base64 32
npm install
npm run db:migrate                   # applies drizzle/*.sql
npm run dev                          # http://localhost:3000
```

Sign in with any email address: the magic link lands in Mailpit at http://localhost:8025. The first sign-in asks for a workspace name, currency and timezone (UF-01).

## Connect your data (Milestone 2)

Settings → Sources → Connect → Use a key. Keys are checked scope by scope, stored encrypted, and never leave the database.

- **Stripe**: a restricted key with read access to Balance, Balance transactions, Charges, Refunds, Disputes, Payouts, Customers, Subscriptions, Products (prices included) and Invoices. Dashboard → Developers → API keys → Create restricted key. Save starts a 12-month backfill of balance transactions; the account becomes a suggested project and its products are sources you can map (UF-03, UF-06, UF-07).
- **RevenueCat**: an API v2 secret key for the project, with read access to projects, apps, customers and the overview metrics; add `project_configuration:integrations:read_write` if Ledger should create the webhook for you. Project settings → API keys → New. One connection per RevenueCat project; each app becomes a suggested project (UF-05).
- **Stripe webhooks**: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`, then put the `whsec_…` it prints in `.env.local` as `STRIPE_WEBHOOK_SECRET`, or paste the endpoint's signing secret into the connection drawer (per connection). Events are verified, logged once, and the money is refetched by a job, so a replayed event never counts twice.
- **RevenueCat webhooks** need a public URL: start the tunnel, set `PUBLIC_WEBHOOK_URL=https://<tunnel>` in `.env.local`, then copy the URL and the Authorization header from the connection drawer into RevenueCat (Project → Integrations → Webhooks) if Ledger could not create it. Deliveries without the header are refused.
- **Jobs** (backfill, webhook refetch, hourly reconcile) run inside `npm run dev` through pg-boss on the same Postgres. Set `RUN_JOBS=false` on a process that should only serve pages.
- Test-mode Stripe objects and RevenueCat sandbox events never enter the ledger. When the same Stripe account is connected directly, RevenueCat's copies of Stripe and Web Billing sales are dropped (PRJ-6); a project can choose RevenueCat instead (`stripeSalesFrom`).

## Home (Milestone 3)

**Today** shows gross volume, net volume or profit so far (the selector), against yesterday or the same day last week at the same time of day, with the intraday chart up to now; hover reads any hour. The rail shows **Owed** (what partners are owed today) and **Payouts** (the last one recorded). **Your overview** has the Date range popover (presets, typed Start and End, two months, Clear, Apply), Daily, Weekly or Monthly, Compare with the previous period or year (⊗ turns it off), and a Project filter. Filters live in the URL, so a view can be bookmarked; Revenue and Unmapped use the same popover. Cards: Gross volume, Net volume, Profit, Expenses (reads "—" until the first expense), Your take, MRR. View more and Explore open the transactions behind a card with the same range and project.

- Ranges are civil days in the workspace timezone, so "Last 7 days" never drifts across a DST change. A one-day range is drawn by the hour.
- MRR is a level, not a sum: Stripe subscriptions from billing start (or trial end) until they end, converted at today's rate, plus App Store periods from RevenueCat (purchase → expiration, before tax, refunded periods excluded). Trials add nothing.
- Background jobs run inside `npm run dev` with the code they started with: after changing anything under `src/integrations`, `src/ingest` or `src/jobs`, restart the dev server before reconnecting a source.

## Expenses (Milestone 4)

**Expenses → Add** takes an amount and currency, a date, a vendor, where it goes (a project, **Shared**, or **Unassigned**), who paid (the business or a partner from Settings → Partners), a category, a note and a receipt (image or PDF, up to 10 MB, served to workspace members only). Another currency is converted at that day's rate and keeps its original amount. **Repeat** Monthly or Yearly makes a recurring expense: every date that has come posts right away, the hourly job posts the next ones, and **Amortize** spreads a yearly one over twelve months ($99 → $8.25 a month, the odd cents on the first months). Expenses → Recurring lists them with their next date; Archive stops one and keeps what it posted.

A **Shared** expense is split across projects for its month: **Even** across the projects active that month, **By revenue** in proportion to each one's net that month (even when nobody earned), **Custom** percentages that must add up to 100, or **Owner pays** (no project carries it). With the Project filter on Home, each project's Expenses card and Profit include its own expenses plus its slice of the shared ones; with All, everything spent counts once.

**Expenses → Import** reads a bank CSV in the browser: comma, semicolon or tab separated, UTF-8 or Windows-1252, either decimal mark, any date order (a day above 12 decides; comma decimals mean day first), one signed amount column or separate debit and credit columns (a card statement whose charges are positive reads with the "−" choice). The preview checks money out, leaves money in unchecked, and dims rows an earlier import already added: each row carries a fingerprint of its date, amount, vendor, description and position among identical rows, so importing the same file or an overlapping export twice adds nothing. Set a project and category per row; **Always** saves the vendor as a rule (Expenses → Rules), applied on the next import and when you type a vendor in Add. Unassigned rows can be placed from the Unassigned tab in bulk.

## Projects, splits, month close, payouts (Milestone 5)

**Projects → New** makes a project with a name, a mark and a start date. A project's page has its overview cards (Your take now subtracts what partners get), then **Transactions**, **Expenses**, **Split** and **Settings**. Settings holds the name, mark and start date, the loss rule (**Carry forward**, **Share losses**, **Owner absorbs**), **Reimburse first**, the sources mapped to the project, and Archive.

**Split → Add partner** puts someone on the project at $0. Their row opens the rule: **Percent** of profit, net or gross, or a **Formula** typed with the variable chips or picked from SPEC's presets. The engine runs in the browser, so **This month** follows every keystroke, unknown names and results below zero are caught before Save, and **Test** shows what the rule gives for each month so far. **Effective from** saves a new version: earlier months keep the rule they had. A partner who paid an expense personally gets it back first when Reimburse first is on.

**Reports** lists every month, Open or Closed. A month's drawer shows each project's profit, the checks (nothing unmapped, no Over, every rule runs) and **Close**, which closes it and every open month before it: figures, allocations and the rule that made them are frozen, and expenses, imports and re-mapping can no longer touch it. Anything that arrives later for a closed month counts at the start of the next open month as an **Adjustment**. **Reopen** asks for a fresh sign-in by email (step-up, ten minutes) and reopens that month and every closed one after it. Settings → Security lists the audit log.

**Payouts** shows what closed months owe each partner (**Due**), what was recorded (**Paid**), or both. **Record** takes an amount (full or partial), a date, a method and a proof (an image or PDF, such as the partner's invoice). The rail on Home shows what partners are owed and the last payout. A month's drawer has each partner's **Statement**: a PDF, or **Copy** for a read-only link (`/s/<token>`) that works without an account. **Export** downloads four CSVs for a date range: transactions, expenses, the split and payouts.

## Micro-entreprise mode (Milestone 6)

**Settings → Workspace → Status: Micro-entreprise** (a euro workspace) counts revenue by the day it was received: Stripe sales on their charge date, App Store and Play Store sales when the store pays. Choose the **Activity** (Services BNC, Services BIC, Sales BIC; a project can override it in its Settings), **Monthly** or **Quarterly** declarations, **Versement libératoire**, **ACRE** with its end date, and whether App Store revenue is its **Net volume** (proceeds, the default) or **Gross volume** (customer price). The **Rates** table holds every rate and threshold with the day it's valid from, seeded with SPEC's 2026 values; check them on urssaf.fr and **Confirm** (each January a banner asks again). Nothing is a constant: change a rate and every open figure follows.

Home then leads with **Received** and **Contributions** (received × rate + CFP, + versement libératoire), Profit is after contributions, and two meters show the year's received revenue against the **Revenue cap** and the **VAT threshold** (a banner and an email at 80% and 100%). The rail adds **To declare**: the contributions of the next declaration and its due date. A project's **Contributions before split** (on by default) takes them off before partners' shares.

**Revenue → Expected** lists each App Store fiscal month's payment, estimated from RevenueCat proceeds, due about 33 days after the month ends. **Mark received** takes the bank amount and day: the sales count that day and any gap is posted as an **Adjustment**. **Reports → Declarations** shows each period's received revenue per activity with **Copy** for urssaf.fr, the estimated contributions and the due date; **Mark declared** records the amount paid, and a reminder email goes 7 days before each due date. **Reports → Revenue log** is the year's livre des recettes, one line per receipt, as CSV or PDF. In this mode a payout's proof is the partner's **Invoice**, and statements say Invoice for the partner's share.

The hourly jobs (reconcile, recurring expenses, micro alerts) run inside the server; `GET /api/jobs/run` with `Authorization: Bearer $CRON_SECRET` runs them on demand, for a cron.

## OAuth and deploying (Milestone 7)

**Settings → Sources → Connect** offers **Connect Stripe** and **Connect RevenueCat** when their OAuth clients are set up (`.env.example`), beside **Use a key**. Stripe goes through a Stripe App with OAuth and read permissions only (Connect's `read_only` scope is now for legacy extensions); RevenueCat through its OAuth with PKCE and read-only scopes, then a pick of the projects the consent covers. Tokens are encrypted like keys and refreshed an hour at a time, under a row lock, so two jobs never spend the same refresh token. Reconnect goes through consent again; Disconnect forgets the tokens. Locally both run against the mock providers (`ca_mock`, `rc_client_mock`), whose consent is automatic.

`docs/DEPLOY.md` is the checklist for Vercel + Neon: environment variables, the daily cron (`vercel.json`, hourly on Pro), registering the Stripe App (`stripe-app/`) and the RevenueCat client. With `RUN_JOBS=false` there are no workers: a job runs after the response, a backfill in 4-minute slices that chain through `/api/jobs/run`. `GET /api/health` says whether the database answers and how jobs run.

## Partners, accountants, passkeys, notifications, exports (Milestone 8)

**Invite** from a partner's drawer (Settings → Partners) or, for an accountant, from Settings → Data. The link goes to that address and works for 7 days; whoever signs in with it and opens the link joins. A **partner** sees Home, Payouts and Reports only, locked to the projects they're on: Your take is their own share, Payouts their own money, Reports their monthly statements, nothing to add or change. An **accountant** reads everything but Settings and can export, and changes nothing. **Disconnect** takes the access away; the history stays.

**Settings → Security → Add** makes a passkey on this device (a session from the last day can; an older one gets a sign-in link first); the sign-in page then has **Passkey** beside Continue. Re-auth — before Reopen, Disconnect and Delete workspace — still sends a link by email, and with a passkey you can do the step right there instead; signing in with a passkey counts as that step for ten minutes. Passkeys belong to the `APP_URL` host: a new domain means making them again.

**Basis** (Settings → Workspace, in the Status form): **Earned** counts a sale on its date, **Received** when the money arrives (App Store and Play Store sales when the store pays, through Revenue → Expected). Micro mode is always Received. Switching never moves a closed month: what counted there stays there, and what the new basis would put there counts in the first open month as an Adjustment. Currency is fixed once money is in the workspace, and the timezone once a month is closed.

**Reports → Project** shows one project's P&L month by month; a month's drawer lists its lines from gross volume down to your take. Export adds a **Projects** CSV (each project's P&L by month).

**Notifications**: the hourly job emails the owner once when a connection stops (its key rejected, consent gone, sync failing), when last month passes its checks (from the 3rd), and when a closed month leaves partners due — each with the link that fixes it. In the app, a stopped connection and a month ready to close show as banners until fixed; what's owed is the Owed rail.

**Settings → Data → Export** downloads everything as one JSON file (money as exact minor units, files base64, no keys, tokens or secrets). **Delete workspace** asks for its name and the re-auth step, disconnects every source (removing the RevenueCat webhook Ledger made) and wipes every OAuth token first, then erases the workspace. Neither provider has an API to remove an install: uninstall the Ledger app in Stripe and revoke its access in RevenueCat (Account → Security) yourself.

## Check it

```sh
npm run typecheck                    # tsc
npm test                             # Vitest: engine, formats, crypto, copy deck, tokens, provider mappers, signatures, FX, dedupe, expenses, micro mode
npm run test:e2e                     # Playwright flows against mock Stripe, RevenueCat and FX servers
npm run check                        # all three
```

The flows never touch real accounts: `tests/mocks/providers.mjs` serves a mock Stripe (`rk_live_mock_full`, `rk_live_mock_noscope`), RevenueCat (`rc_mock_full`, `rc_mock_nowebhook`, `rc_mock_noapps`, `rc_mock_quiet` with apps but no history, for flows that post their own sales, and `rc_mock_flaky_<id>`, which `POST /__mock/revoke?key=…` turns down) and FX on :4010. Passkeys run against Chromium's virtual authenticator. Playwright starts the mocks and `npm run dev` pointed at them when nothing listens on :3000 and :4010. Next.js allows one dev server per folder, so if yours is already running, start it with `npm run dev:mock` instead (same app, mock providers) before `npm run test:e2e`. Run `npx playwright install chromium` once.

## Layout

| Path | Holds |
|---|---|
| `src/app/` | Routes. `(app)/` is the shell (session + workspace required), `(auth)/sign-in`, `onboarding/workspace` |
| `src/app/globals.css` | DESIGN.md tokens as CSS variables, type roles |
| `src/ui/` | Components: shell (top bar, nav, sidebar), page primitives (title, tabs, chips, table, cards), fields, buttons |
| `src/engine/` | Split engine: formula parser, evaluator, waterfall, loss rules, rounding. See `src/engine/README.md` |
| `src/lib/copy.ts` | Every UI string, from DESIGN.md §8. `proposed` holds words the deck doesn't have yet |
| `src/lib/format.ts` | Money, dates, times, counts in the workspace locale; money is `bigint` minor units |
| `src/lib/auth.ts` | Better Auth: magic link via Mailpit (SMTP) and passkeys, sessions in Postgres |
| `src/lib/crypto.ts` | AES-256-GCM for keys and tokens at rest |
| `src/lib/queries.ts` | Reads for the pages: entries by tab, range, project and source; connections with their sources |
| `src/lib/calendar.ts`, `ranges.ts`, `buckets.ts` | Civil days and timezones (DST-safe), date-range presets and comparisons, chart buckets |
| `src/lib/metrics.ts`, `chart.ts`, `home.ts`, `overview-data.ts` | Home: metric math and MRR spans, axis ticks in exact minor units, the render model, and its queries |
| `src/ui/DateRangePicker.tsx`, `RangeChip.tsx` | The date range popover and the chip that carries it, on any page with a range |
| `src/integrations/` | Stripe (API `2026-09-30.endive`) and RevenueCat (API v2) clients, key checks, mappers to ledger entries, backfill and reconcile; `signature.ts` for `t=,v1=` webhooks; `fx/` for daily ECB rates |
| `src/ingest/` | Idempotent entry upsert, source → project mapping with inheritance, the dedupe rule, FX conversion |
| `src/jobs/` | pg-boss queues and workers: backfill, reconcile (hourly), Stripe refetch, recurring expenses (hourly); without workers, `inline.ts` runs them after the response and `run.ts` is the cron's list |
| `src/integrations/oauth/` | OAuth for both providers: endpoints, PKCE and state, encrypted grants with locked refresh, the end of each sign-in |
| `src/app/api/webhooks/` | `stripe` (one endpoint, signature per connection) and `revenuecat/[connectionId]` (Authorization header, optional HMAC) |
| `src/instrumentation.ts` | Starts the workers inside the Next.js server |
| `src/expenses/` | Expense store (FX at the expense date, receipts, audit), recurring postings, CSV import and vendor rules, per-day totals and shared allocation (`days.ts`, pure) |
| `src/lib/csv.ts`, `bank.ts`, `allocation.ts`, `recurrence.ts`, `import-rows.ts` | Pure: CSV parsing, bank amounts, dates and columns, the four allocation modes, posting schedules, import row checks |
| `src/partners/` | Partners: name and optional email |
| `src/projects/`, `src/split/` | Projects; the Split on top of `src/engine/`: month figures from the ledger, runs with frozen months, rule versions, close and reopen, Your take by day |
| `src/payouts/`, `src/statements/`, `src/exports/` | Payouts and what's due or owed; statements (page, PDF, links); the accountant's CSVs |
| `src/micro/` | Micro-entreprise mode: Apple's fiscal calendar and store payments, rates with valid-from days, declaration periods (all pure), contributions in SQL, declarations, thresholds and reminders, the revenue log |
| `src/lib/basis.ts` | When an entry counts (earned or received) and how much was received, in SQL and TypeScript |
| `src/lib/pdf.ts` | A small PDF writer (A4, Helvetica, WinAnsi) for statements and the revenue log |
| `src/lib/reauth.ts` | Step-up sign-in (a link by email, or a passkey sign-in) for Reopen, Disconnect and Delete workspace |
| `src/lib/access.ts`, `src/team/` | Roles and what each sees (owner, partner, accountant); invites and access |
| `src/lib/basis-switch.ts` | Basis changes that keep closed months as they closed; which workspace settings are fixed |
| `src/notify/` | UF-37 notices: sync errors, months ready to close, payouts due; emailed once, shown as banners |
| `src/lib/workspace-delete.ts`, `src/exports/everything.ts` | Delete workspace (tokens first) and the JSON export of everything |
| `src/db/` | Drizzle schema and client; migrations in `drizzle/` |
| `src/proxy.ts` | Redirects signed-out requests to `/sign-in` |
| `tests/e2e/` | Playwright flows named after FLOWS.md ids |
| `tests/mocks/providers.mjs` | Mock Stripe, RevenueCat and FX for the flows |
