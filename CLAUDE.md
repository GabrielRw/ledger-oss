# Ledger

Web app for indie developers: what each product earned, what it cost, and what each partner is owed, every month, to the cent.
Sources: Stripe (one SaaS) and RevenueCat (several iOS apps). Some projects have a cofounder with custom split rules. Supports French micro-entreprise mode.

## Read first

| File | What it holds |
|---|---|
| `docs/SPEC.md` | What to build: integrations, data model, money logic, split engine, micro mode, acceptance criteria |
| `docs/DESIGN.md` | Every visual and every UI word. |
| `docs/FLOWS.md` | 45 user flows; each becomes a Playwright test |
| `docs/BOARD.md` | 80 features with phase and priority; update Status as you go |

## Build order

One milestone at a time. At the end of each: run all tests, update `docs/BOARD.md`, say what works and how to try it, then wait for the owner's go.

| # | Milestone | Done when |
|---|---|---|
| 0 | Scaffold: Next.js (App Router, TS), Drizzle + Postgres (`docker compose`), magic-link auth through Mailpit, DESIGN.md tokens as CSS variables, app shell (top bar, nav pills, sidebar) | `npm run dev` shows the empty shell laid out as DESIGN.md §5 describes; Vitest and Playwright run |
| 1 | Split engine, pure TypeScript in `src/engine/`: formula parser → AST → evaluator, waterfall, loss rules, rule versions, largest-remainder rounding | Unit tests cover every preset, loss rule and rounding case in SPEC.md |
| 2 | Sources with keys: Stripe restricted key → backfill `balance_transactions` → ledger; RevenueCat API v2 key → projects and apps; webhook endpoints; dedupe; Unmapped queue | The owner's real data shows in Revenue; no sale counted twice |
| 3 | Home: Today block, rail, overview cards, filter chips, date range popover | Home and the date picker match DESIGN.md |
| 4 | Expenses: add, recurring, CSV import, shared allocation | UF-22 to UF-25 pass |
| 5 | Projects, Split UI, month close, payouts, statements | UF-09 to UF-16 and UF-26 to UF-31 pass |
| 6 | Micro-entreprise mode | UF-39 to UF-45 pass |
| 7 | OAuth for Stripe and RevenueCat, then deploy (Vercel + Neon) | UF-02 and UF-04 pass on the deployed URL |
| 8 | Partner access, notifications, exports | Every MVP row in BOARD.md is Done |

## Rules

- Money is integer cents (`bigint`). Never floats. Formulas compute with exact decimals and round once, at the end.
- No `eval` or `new Function` anywhere, above all in the formula engine.
- UI uses only DESIGN.md tokens and words from its Copy deck. Ask before adding a word that isn't there.
- Check Stripe's and RevenueCat's current API docs before writing integration code; SPEC.md reflects mid-2026 knowledge.
- Read-only access to Stripe and RevenueCat. The app never moves money.
- Secrets live in `.env.local`, never in code, commits or logs. Tokens and keys are encrypted in the database.
- Pin dependency versions. Prefer small libraries and the platform over large frameworks.
- Micro-entreprise rates and thresholds are editable defaults, never hard-coded constants.

## Local setup

- Needs Node.js LTS, Docker, the Stripe CLI, and a tunnel (cloudflared or ngrok) for RevenueCat webhooks.
- `docker compose up -d` starts Postgres on 5432 and Mailpit on http://localhost:8025, where magic-link emails land.
- Copy `.env.example` to `.env.local` and fill it in.
- Stripe webhooks: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`. Once Connect OAuth is in, add `--forward-connect-to` with the same URL.
- RevenueCat webhooks need a public HTTPS URL: start the tunnel and set `<tunnel URL>/api/webhooks/revenuecat/<connectionId>` in RevenueCat.
- Keys first (Milestone 2), OAuth later (Milestone 7): RevenueCat may need to approve an OAuth client, and both providers need registered redirect URLs.
