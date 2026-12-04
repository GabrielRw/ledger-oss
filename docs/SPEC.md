# Ledger build spec

## Goal

Build **Ledger**: a private web app that shows a solo founder what each product earned, what it cost, and what each cofounder is owed, every month, to the cent.

The owner runs several iOS apps billed through RevenueCat and one Stripe SaaS, as a French micro-entreprise or a company. Some apps have a cofounder, and each project has its own split rules. All money lands in the owner's accounts; the owner pays cofounders out by hand.

Core loop:

1. Connect Stripe and RevenueCat (keys first, OAuth later).
2. Map every sale to a project.
3. Add expenses, direct or shared.
4. The split engine computes each partner's share per project per month.
5. Close the month; statements are frozen.
6. Record payouts until every balance is zero.

Every screen follows `docs/DESIGN.md` exactly. Every flow in `docs/FLOWS.md` must work end to end.

## Stack and architecture

Local first, deployable later. OAuth secrets, tokens and webhooks need a server, so this is a full-stack app, not a static page.

| Layer | Choice |
| --- | --- |
| App | Next.js (App Router, TypeScript, latest stable); Vercel when deployed |
| Database | Postgres 16 (Docker locally; Neon or Supabase deployed) with Drizzle ORM and migrations |
| Auth | Password (set with `npm run set-password`; no sign-up), email magic link when the password is left empty (first sign-in, invites), passkeys (Better Auth); Mailpit catches email locally |
| Jobs | pg-boss on the same Postgres: backfill, hourly reconcile, FX rates, recurring expenses, reminders |
| Webhooks | `/api/webhooks/stripe` and `/api/webhooks/revenuecat/[connectionId]` |
| UI | React with CSS variables from DESIGN.md; charts as small custom SVG components |
| Money | Integer minor units (`bigint`), never floats |
| Formulas | Own parser → AST → evaluator; no `eval`, no `new Function` |
| Tests | Vitest for engine and parsers, Playwright for flows |

Sync model: backfill on connect, webhooks for live events, an hourly reconcile job for anything missed. Every entry is idempotent on `(source, external_id)`.

Money flow: Stripe, RevenueCat, manual and CSV → Ingest (backfill, webhooks, reconcile, dedupe) → Ledger → Projects (mapping) → Split engine → Statements and payouts.

## Integrations

Both sources accept a pasted read-only key (build this first) and OAuth with read-only access (Milestone 7). Check both providers' current docs before coding; details below are from mid-2026 knowledge.

**Stripe**

- Key: a restricted key with read access to Balance, Balance transactions, Charges, Refunds, Disputes, Payouts, Customers, Subscriptions, Products, Prices, Invoices.
- OAuth: Stripe Connect OAuth for Standard accounts, `scope=read_only`. Authorize at `https://connect.stripe.com/oauth/authorize`, exchange the code at `https://connect.stripe.com/oauth/token`, store `stripe_user_id`. Call the API with the platform secret key plus the `Stripe-Account` header. If Stripe now routes read-only third-party access through Stripe Apps OAuth, use that instead.
- Backfill: `balance_transactions` (gross, fee, net per row, `expand[]=data.source`), then `payouts`, `subscriptions` for MRR, `balance` for available and pending.
- Live: webhooks for `charge.succeeded`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `invoice.paid`, `payout.paid`, `customer.subscription.*`. Verify every signature.
- Ignore test mode (`livemode=false`).

**RevenueCat**

- Key: one API v2 secret key per RevenueCat project, read-only permissions.
- OAuth: RevenueCat API v2 OAuth (authorization code + PKCE). Register an OAuth client with RevenueCat first; it may need their approval.
- Discovery: list projects and apps; each app becomes a suggested project. Apps named after one product on several stores ("Name (App Store)", "Name (Play Store)") share one; Test Store gets none.
- Backfill: API v2 metrics and charts endpoints where available; otherwise import a RevenueCat CSV export.
- Live: one webhook per RevenueCat project to `/api/webhooks/revenuecat/[connectionId]` with a generated Authorization header. If the API can't create it, show URL and header with copy buttons.
- Read `price` (USD), `price_in_purchased_currency`, `currency`, `commission_percentage`, `tax_percentage`, `takehome_percentage`, `store`, `app_id`, `product_id`, `transaction_id`, `environment`. Skip `SANDBOX`.
- Revenue events: `INITIAL_PURCHASE`, `RENEWAL`, `NON_RENEWING_PURCHASE`, `PRODUCT_CHANGE`. Refunds arrive as `CANCELLATION` with reason `CUSTOMER_SUPPORT`; `REFUND_REVERSED` restores them.

**No double counting**

RevenueCat can also carry Stripe and Web Billing sales. When the same Stripe account is connected, count those sales from Stripe only and drop RevenueCat events whose `store` is `STRIPE` or `RC_BILLING`. A per-project setting can flip this.

**Connection states**

Connected, Syncing, Error, Expired. Each shows last sync time and a Reconnect action.

## Data model

One ledger table holds every money event; everything else points at it. Amounts are minor units plus a currency code.

| Table | Key fields |
| --- | --- |
| `workspace` | name, base_currency, timezone, revenue_basis (earned, cash), regime (company, micro_fr), declare_every (month, quarter) |
| `user` | email, name, passkeys |
| `membership` | user, workspace, role (owner, cofounder, accountant) |
| `partner` | name, email, user (optional; a partner may never log in) |
| `connection` | provider (stripe, revenuecat), external_account_id, auth (oauth, key), token_enc, webhook_secret_enc, status, last_synced_at |
| `source` | connection, kind (stripe_account, stripe_product, rc_project, rc_app), external_id, project |
| `project` | name, icon, start_date, activity, loss_rule, reimburse_first, stripe_sales_from, archived_at |
| `mapping_rule` | project, field, operator, value, priority |
| `entry` | project (nullable = unmapped), source, external_id (unique per source), type, occurred_at, received_at, gross, fee, tax, net, currency, net_base, fx_rate, status, description, raw (jsonb) |
| `expense` | project (null = shared), amount, currency, date, vendor, category, paid_by (company or partner), allocation, recurring, receipt |
| `recurring_expense` | template fields, cadence (monthly, yearly), amortize, next_date |
| `split_rule` | project, partner, position, type (percent, formula), basis, value or formula, effective_from, effective_to |
| `period` | project, month, status (open, closed), totals (jsonb), closed_at, closed_by |
| `allocation` | period, partner, amount, rule_snapshot |
| `payout` | partner, project (optional), amount, currency, paid_at, method, note, proof |
| `fx_rate` | date, base, quote, rate |
| `tax_rate` | regime, activity, kind, rate, valid_from |
| `declaration` | period, activity, received, contributions, due_on, declared_at, paid |
| `audit_log` | actor, action, target, before, after, at |

Entry types: sale, renewal, refund, dispute, dispute_won, fee, adjustment. Entry statuses: succeeded, refunded, disputed, pending, failed.

## Money logic

All math runs per project per month, in the workspace base currency.

```
net    = gross − refunds − fees − taxes
profit = net − expenses − shared            (micro mode: − contributions too)
```

| Term | Where it comes from |
| --- | --- |
| gross | Stripe charge amount; RevenueCat `price` |
| refunds | Stripe refunds and lost disputes; RevenueCat refund events. Negative, in the month they happen |
| fees | Stripe `fee` on balance transactions; store commission = price × `commission_percentage`, halved for App Store sales from the connection's Apple Small Business Program day when RevenueCat still reports the standard tier (> 18%), since it only applies the program to events sent after it is set |
| taxes | price × `tax_percentage` (RevenueCat); Stripe Tax amounts when present |
| expenses | Expenses assigned to the project |
| shared | The project's slice of shared expenses |

- Shared allocation, set per expense with a workspace default: Even across active projects, By revenue (share of that month's net), Custom %, or Owner pays (kept out of splits).
- Recurring expenses post on their date. Yearly ones can amortize monthly: Apple Developer Program $99/yr becomes $8.25/mo.
- Currency: convert at the daily rate of the entry date; keep original and converted amounts.
- Basis: earned by sale date is the default, micro-entreprise mode included. Micro mode's declarations, thresholds and revenue log count by received date whatever the basis.
- Closed months never change. Late refunds post to the next open month as adjustments.

## Split engine

Each project has an ordered list of partner rules; the owner gets whatever is left. Percent rules are formulas under the hood (`basis * pct`), so one engine runs both.

Each month, per project:

1. Start from `profit`.
2. If Reimburse first is on, pay back expenses partners covered personally.
3. Apply the loss rule, so carried losses are offset before anything is shared.
4. Floor the result at 0. That is `distributable`.
5. Evaluate partner rules in order; each returns an amount of 0 or more.
6. The owner gets the remainder.
7. Round with the largest-remainder method so allocations add up to `distributable` exactly.

Loss rules: **Carry forward** (default) adds a negative month to a carried loss that later profit offsets first. **Share losses** charges percent partners their share, lowering their balance. **Owner absorbs** resets negative months to zero.

**Formula language**

| Part | Spec |
| --- | --- |
| Variables | `gross`, `refunds`, `fees`, `taxes`, `net`, `expenses`, `shared`, `profit`, `distributable`, `remaining`, `mrr`, `month`, `ytd_profit`, `lifetime_profit`; micro mode adds `received`, `contributions`, `available` |
| `remaining` | `distributable` minus what earlier partners in the list already got |
| `month` | Months since project start; first month = 1 |
| `available` | Micro mode: profit (after Reimburse first) − the owner's contributions − what earlier months fell short by; never below 0. A month below 0 carries the whole shortfall, expenses and contributions, to the next. For a split where each side keeps the same after their own rate: `available / (2 - <partner rate>)` |
| Operators | `+ - * / ( )`, `< <= > >= == !=`, `and or not` |
| Literals | Numbers in base-currency units; `50%` means 0.5 |
| Functions | `min`, `max`, `if(cond, a, b)`, `round(x, digits)`, `clamp(x, lo, hi)`, `tier(x, limit1, rate1, …, rateN)` |
| `tier` | Marginal: `tier(x, 5000, 30%, 20%)` = 30% of the first 5,000 plus 20% of the rest |
| Result | This partner's amount for the month; below 0 is an error |

**Presets**

| Preset | Formula |
| --- | --- |
| 50/50 of profit | `distributable * 50%` |
| 30% of net revenue | `net * 30%` |
| Owner recoups first $500 | `max(distributable - 500, 0) * 50%` |
| Tiered | `tier(distributable, 5000, 30%, 20%)` |
| Retainer + bonus | `200 + distributable * 10%` |
| Capped | `min(distributable * 50%, 2000)` |
| Drops after year one | `if(month <= 12, distributable * 50%, distributable * 30%)` |

**Editor and guards**

- Variable chips with autocomplete; inline errors for unknown names, divide by zero, and results below 0.
- Live preview with this month's numbers, plus a test run over the last 12 months before saving.
- Rules are versioned by effective-from date; closed months keep their rule snapshot.
- If partners' total exceeds `distributable`, the owner's remainder goes negative: show an Over badge and block closing until fixed.
- The parser accepts only this grammar, 500 characters max.

## Languages

The app runs in English or French: one setting per workspace (Settings → Workspace → Language), stored as `workspace.locale` (`en-US`, `fr-FR`), which also sets number and date formats. Signed-out pages follow the browser's language. Every UI string has both versions (DESIGN.md §8 Languages).

## Micro-entreprise mode (France)

In a micro-entreprise, URSSAF contributions are charged on revenue received, and no expense or partner payout is deductible. The owner declares all of it, the partner's part included, so contributions are the owner's alone. This mode prepares each declaration from revenue received, while splits, month close, payouts and the dashboard count by sale date, with contributions estimated on those sales. The owner turns it on in Settings → Workspace.

| Setting | Default for 2026, editable |
| --- | --- |
| Activity, per project | Services BNC (workspace default), Services BIC, Sales BIC |
| Contribution rate | 26.1% services BNC · 21.2% services BIC · 12.3% sales |
| Versement libératoire (optional) | 2.2% BNC · 1.7% services BIC · 1% sales |
| CFP | 0.2% BNC · 0.1% commerce · 0.3% crafts |
| ACRE | Rate override with an end date |
| Declaration | Monthly or quarterly |
| Revenue cap | €83,600 services · €203,100 sales |
| VAT franchise threshold | €37,500 services · €85,000 sales |

Store every rate and threshold with a valid-from date, and ask the owner to confirm them on urssaf.fr each January. The app estimates; it never files.

- **Received date**: Stripe sales count on the charge date (setting: payout date). App Store sales count when Apple pays. MVP estimates each Apple payment from RevenueCat proceeds per Apple fiscal month, about 33 days after it ends; the owner taps Mark received with the bank amount and date. V1 imports App Store Connect finance reports.
- **Store amount**: proceeds received from Apple (default) or customer price. A workspace setting the owner confirms with an accountant.
- **Contributions** per period and activity = received × (rate + CFP, + versement libératoire if on).
- **Profit** in this mode = net − expenses − shared, as elsewhere: partners split it before contributions.
- **Owner after URSSAF**: the owner's remainder − the month's contributions, estimated on that month's sales. Home shows it as Your take, beside After URSSAF (net − contributions); the Split tab shows Contributions and You after them. A partner's view, statements and payouts never show URSSAF.
- **Partner payouts**: statements show the amount the partner invoices; a payout can require that invoice as proof.
- **Declarations**: per period, received revenue by activity, estimated contributions, and due date (monthly: end of the next month; quarterly: Apr 30, Jul 31, Oct 31, Jan 31). Mark declared with the amount paid. Remind 7 days before.
- **Thresholds**: year-to-date received revenue against the revenue cap and the VAT threshold; warn at 80%, alert at 100%.
- **Revenue log** (livre des recettes): yearly CSV and PDF, one line per receipt with date received, payer, amount, payment method, reference.

## Screens and navigation

Every screen reuses the three Stripe patterns in DESIGN.md and only the words in its Copy section.

Top bar: workspace switcher, Search, avatar menu (Settings, Sign out). Nav pills: Home, Revenue, Expenses, Projects, Payouts, Reports.

| Screen | Pattern | Contents |
| --- | --- | --- |
| Home | Today + Your overview | Today: Gross volume vs Yesterday, intraday chart; rail: Owed, Payouts, plus To declare in micro mode. Overview: Date range, Daily, Compare, Project chips; Add, Edit; cards: Gross volume, Net volume, Profit, Expenses, Your take, MRR |
| Date range | Date picker popover | Presets Today to All time, Start and End fields, two months, Clear, Apply |
| Revenue | Payments page | Sidebar: Transactions, Subscriptions, Unmapped. Tabs: Succeeded, Refunded, Disputed, All. Columns: Amount, Status, Project, Source, Description, Date |
| Expenses | Payments page | Sidebar: Expenses, Recurring, Rules, Import. Tabs: All, Shared, Unassigned. Columns: Amount, Category, Project, Paid by, Vendor, Date |
| Projects | Payments page | Columns: Name, MRR, Net, Profit, Split. Detail: overview cards, then tabs Transactions, Expenses, Split, Settings |
| Split | Table + drawer | Columns: Partner, Rule, This month, Owed. Drawer: Percent or Formula, preview, Effective from, Save |
| Payouts | Payments page | Tabs: Due, Paid, All. Record button. Columns: Partner, Amount, Period, Project, Status, Date |
| Reports | Payments page | Months with Open or Closed badges; Close, Statements, Export; micro mode adds Declarations and Revenue log |
| Settings | Sidebar pages | Sources, Workspace, Partners, Rules, Security, Data |
| Onboarding | Full page, one step each | Connect Stripe, Connect RevenueCat, Projects, Splits, Done |
| Cofounder view | Home, read-only | Their projects only: Home, Payouts, Statements |

## Security and privacy

The app reads money data and never moves money.

- OAuth with `state` checks and PKCE where supported; request read-only scopes only.
- Encrypt tokens, keys and webhook secrets at rest (AES-256-GCM, key from env or KMS). Never send them to the browser or write them to logs.
- Verify every webhook: Stripe signature, RevenueCat Authorization header. Reject unknown connection ids.
- Scope every query by workspace. Cofounders see only projects they're on, read-only.
- Passkeys or TOTP for the owner. Re-auth before disconnecting, reopening a month, or deleting data.
- Audit log for rule changes, closes, reopens, payouts and connections.
- Formulas run through the whitelist parser only.
- Export everything as CSV or JSON; deleting the workspace revokes OAuth tokens first.

## Acceptance criteria and tests

MVP is done when every box below is ticked.

- [ ] Stripe connects (key, then OAuth), read-only; 12 months backfill; net volume matches Stripe's for the same range within $0.01.
- [ ] RevenueCat connects (key, then OAuth); a test webhook shows in Revenue within 60 seconds; sandbox events never appear.
- [ ] Each RevenueCat app and Stripe account becomes a suggested project; unmapped entries show a count until assigned.
- [ ] No sale is counted twice across Stripe and RevenueCat.
- [ ] Expenses: add, recurring, CSV import with column mapping, and all four shared allocation modes.
- [ ] Split engine unit tests pass for percent rules, every preset, all three loss rules, reimbursements, rule versions, and exact-cent rounding.
- [ ] Closing a month freezes its numbers; a late refund lands in the next open month as an adjustment.
- [ ] Recording a payout updates the partner's balance; each partner gets a monthly statement as PDF and link.
- [ ] An invited cofounder sees only their projects, read-only.
- [ ] Home, the date picker and tables match DESIGN.md.
- [ ] Every flow in FLOWS.md passes as a Playwright test.
- [ ] Micro mode: contributions per period equal received revenue × rates to the cent; cap and VAT alerts fire at 80% and 100%; the revenue log lists every receipt.

## Out of scope and open questions

Not in MVP: sending money, tax filing, invoicing, equity or cap tables, bank feeds (V1), a mobile app (Later), e-invoicing (in France, receiving from Sept 2026 and issuing from Sept 2027 go through an approved platform). App Store Connect payouts move to V1 for micro mode.

- If RevenueCat doesn't approve the OAuth client in time, ship with keys.
- Default revenue basis outside micro mode: earned (by sale date) or cash (by payout date)?
- Default shared-cost rule: even split or by revenue?
- Do cofounders log in, or only receive statement links?
- Is the app revenue BNC or BIC services? URSSAF or an accountant decides, and it sets the rate.
- Cofounder apps under a micro-entreprise put every contribution on the owner. An accountant can say whether separate store accounts or a company fit better.
