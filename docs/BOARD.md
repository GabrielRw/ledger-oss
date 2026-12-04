# Product board

80 features across 11 areas: 62 in MVP (41 of them P0), 16 in V1, 2 Later.
Milestone refers to the build order in CLAUDE.md. Update Status (Not started, In progress, Done) as you build.

- **MVP**: first usable release. **V1**: the release after. **Later**: once the tool is in daily use.
- **P0**: the phase fails without it. **P1**: ships in the phase. **P2**: can slip to the next phase.

## Connections

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| CON-1 | Stripe OAuth, read-only | MVP | P0 | M7 | Done | UF-02 |
| CON-2 | Stripe restricted-key fallback | MVP | P1 | M2 | Done | UF-03 |
| CON-3 | RevenueCat OAuth | MVP | P0 | M7 | Done | UF-04 |
| CON-4 | RevenueCat API key fallback | MVP | P0 | M2 | Done | UF-05 |
| CON-5 | Webhook ingest for both sources | MVP | P0 | M2 | Done | UF-04, UF-06 |
| CON-6 | Backfill with progress | MVP | P0 | M2 | Done | UF-06 |
| CON-7 | Hourly reconcile job | MVP | P1 | M2 | Done | UF-06 |
| CON-8 | Connection status and reconnect | MVP | P0 | M2 | Done | UF-08 |
| CON-9 | Several accounts per provider | V1 | P1 | After MVP | Not started | UF-02, UF-04 |
| CON-10 | Bank feed (Mercury API or Plaid) | Later | P2 | After MVP | Not started | UF-24 |
| CON-11 | App Store Connect payouts for cash basis | V1 | P2 | After MVP | Not started | UF-40 |

## Projects

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| PRJ-1 | Suggested projects from apps and accounts | MVP | P0 | M2 | Done | UF-07 |
| PRJ-2 | Create, edit, archive projects | MVP | P0 | M5 | Done | UF-09 |
| PRJ-3 | Map by account, app or product | MVP | P0 | M2 | Done | UF-10 |
| PRJ-4 | Map by Stripe metadata rules | V1 | P1 | After MVP | Not started | UF-10 |
| PRJ-5 | Unmapped queue and bulk assign | MVP | P0 | M2 | Done | UF-11 |
| PRJ-6 | Stripe and RevenueCat dedupe | MVP | P0 | M2 | Done | UF-04 |

## Revenue

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| REV-1 | Transactions table | MVP | P0 | M2 | Done | UF-19, UF-21 |
| REV-2 | Status tabs | MVP | P0 | M2 | Done | UF-19 |
| REV-3 | Filters: date, project, source | MVP | P0 | M2 | Done | UF-17 |
| REV-4 | Transaction drawer with fees and tax | MVP | P1 | M2 | Done | UF-21 |
| REV-5 | Refunds and disputes as negative entries | MVP | P0 | M2 | Done | UF-27 |
| REV-6 | Multi-currency with daily FX | MVP | P1 | M2 | Done | UF-36 |
| REV-7 | Subscriptions list and MRR | V1 | P1 | After MVP | In progress | UF-17 |
| REV-8 | Global search | V1 | P2 | After MVP | Not started | UF-20 |

## Expenses

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| EXP-1 | Add and edit expenses | MVP | P0 | M4 | Done | UF-22 |
| EXP-2 | Shared expenses, four allocation modes | MVP | P0 | M4 | Done | UF-25 |
| EXP-3 | Recurring and amortized expenses | MVP | P1 | M4 | Done | UF-23 |
| EXP-4 | CSV import with column mapping | MVP | P1 | M4 | Done | UF-24 |
| EXP-5 | Auto-categorize rules | V1 | P1 | After MVP | Done | UF-24 |
| EXP-6 | Receipt upload | V1 | P2 | After MVP | Done | UF-22 |
| EXP-7 | Paid by partner, reimbursable | MVP | P1 | M4 | Done | UF-16, UF-22 |

## Splits

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| SPL-1 | Partners per project | MVP | P0 | M5 | Done | UF-12 |
| SPL-2 | Percent rules on profit, net or gross | MVP | P0 | M5 | Done | UF-13 |
| SPL-3 | Formula rules with safe parser | MVP | P0 | M1 | Done | UF-14 |
| SPL-4 | Rule presets | MVP | P1 | M5 | Done | UF-14 |
| SPL-5 | Live preview and 12-month test | MVP | P1 | M5 | Done | UF-14 |
| SPL-6 | Rule versions by effective date | MVP | P0 | M1 | Done | UF-15 |
| SPL-7 | Loss rules | MVP | P0 | M1 | Done | UF-16, UF-35 |
| SPL-8 | Reimburse-first waterfall | MVP | P1 | M1 | Done | UF-16 |
| SPL-9 | Exact-cent rounding | MVP | P0 | M1 | Done | UF-26 |
| SPL-10 | Over-allocation guard | MVP | P0 | M1 | Done | UF-14, UF-26 |

## Payouts

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| PAY-1 | Owed balance per partner | MVP | P0 | M5 | Done | UF-29 |
| PAY-2 | Record payout, full or partial | MVP | P0 | M5 | Done | UF-29 |
| PAY-3 | Payout history with status badges | MVP | P0 | M5 | Done | UF-29 |
| PAY-4 | Partner statements, PDF and link | MVP | P1 | M5 | Done | UF-30 |
| PAY-5 | Payout due reminders | V1 | P2 | M8 | Done | UF-37 |
| PAY-6 | Send payouts via Wise or Stripe | Later | P2 | After MVP | Not started | UF-29 |

## Home

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| HOME-1 | Today: metric, intraday chart, compare | MVP | P0 | M3 | Done | UF-17 |
| HOME-2 | Rail: Owed and Payouts | MVP | P0 | M3 | Done | UF-17 |
| HOME-3 | Overview cards with charts | MVP | P0 | M3 | Done | UF-17 |
| HOME-4 | Date range picker | MVP | P0 | M3 | Done | UF-17 |
| HOME-5 | Granularity, Compare, Project chips | MVP | P0 | M3 | Done | UF-17 |
| HOME-6 | Add and Edit cards | V1 | P1 | After MVP | Not started | UF-18 |
| HOME-7 | Explore to filtered transactions | V1 | P1 | After MVP | In progress | UF-19 |

## Reports

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| REP-1 | Month close and lock | MVP | P0 | M5 | Done | UF-26 |
| REP-2 | Adjustments after close | MVP | P1 | M5 | Done | UF-27 |
| REP-3 | Reopen with audit | MVP | P1 | M5 | Done | UF-28 |
| REP-4 | P&L by project and month | MVP | P1 | M8 | Done | UF-26 |
| REP-5 | CSV export | MVP | P1 | M8 | Done | UF-31 |
| REP-6 | Accountant bundle of PDFs | V1 | P2 | After MVP | Not started | UF-31 |

## Team

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| TEAM-1 | Roles: owner, cofounder, accountant | MVP | P1 | M8 | Done | UF-32 |
| TEAM-2 | Invite cofounder, scoped read-only | MVP | P1 | M8 | Done | UF-32, UF-33 |
| TEAM-3 | End partnership and final settlement | V1 | P1 | After MVP | Not started | UF-34 |

## Platform

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| PLT-1 | Magic link and passkeys | MVP | P0 | M0 | Done | UF-01 |
| PLT-2 | Token encryption, webhook verification | MVP | P0 | M2 | Done | UF-02, UF-04 |
| PLT-3 | Audit log | MVP | P1 | M5 | Done | UF-28 |
| PLT-4 | Notifications, email and in-app | V1 | P2 | M8 | Done | UF-37 |
| PLT-5 | Data export and workspace delete | V1 | P1 | M8 | Done | UF-38 |
| PLT-6 | Workspace settings: currency, timezone, basis | MVP | P0 | M0 | Done | UF-01 |

## Micro-entreprise

| ID | Feature | Phase | Priority | Milestone | Status | Flows |
| --- | --- | --- | --- | --- | --- | --- |
| MIC-1 | Micro-entreprise mode and settings | MVP | P0 | M6 | Done | UF-39 |
| MIC-2 | Rates and thresholds with valid-from dates | MVP | P0 | M6 | Done | UF-39, UF-44 |
| MIC-3 | Revenue by received date | MVP | P0 | M6 | Done | UF-40 |
| MIC-4 | Apple payment estimate and Mark received | MVP | P0 | M6 | Done | UF-40 |
| MIC-5 | Contributions before split | MVP | P0 | M6 | Done | UF-13, UF-14 |
| MIC-6 | Declaration helper and reminders | MVP | P1 | M6 | Done | UF-41 |
| MIC-7 | Revenue cap and VAT threshold alerts | MVP | P1 | M6 | Done | UF-42 |
| MIC-8 | Revenue log export (livre des recettes) | MVP | P1 | M6 | Done | UF-43 |
| MIC-9 | Partner invoice as payout proof | V1 | P1 | M6 | Done | UF-45 |
| MIC-10 | French UI and number formats | V1 | P2 | After MVP | Not started | UF-39 |
