# User flows

45 flows in six groups. Each one becomes a Playwright test named after its ID. BOARD.md links features to these IDs.

## Onboarding and connections

| ID | Flow | Steps | Result |
| --- | --- | --- | --- |
| UF-01 | Sign up | Email → magic link or passkey → name workspace → base currency, timezone | Empty workspace |
| UF-02 | Connect Stripe | Connect → Stripe consent (read-only) → back in app | Stripe shows Syncing, then Connected |
| UF-03 | Stripe key fallback | Use a key → paste restricted key → scopes checked → Save | Same as UF-02 |
| UF-04 | Connect RevenueCat | Connect → RevenueCat consent → pick projects → webhook set, or URL and header copied | Apps listed; events arriving |
| UF-05 | RevenueCat key fallback | Paste API v2 key per project → checked → copy webhook URL and header into RevenueCat | Same as UF-04 |
| UF-06 | Backfill | Progress per source → months fill in → toast when done | History on Home |
| UF-07 | Confirm projects | Suggested projects from apps and Stripe account → rename, merge, skip → icon | Projects created |
| UF-08 | Reconnect or disconnect | Error banner → Reconnect → consent again; or Disconnect → confirm with re-auth | Source healthy, or removed with history kept |

## Projects, mapping and splits

| ID | Flow | Steps | Result |
| --- | --- | --- | --- |
| UF-09 | Create project | Projects → New → name, icon, start date | Empty project |
| UF-10 | Map sources | Project → Settings → Sources → add app, Stripe account, product or metadata rule | New entries land in the project |
| UF-11 | Fix unmapped | Revenue → Unmapped → select rows → Assign → optional Always rule | Unmapped count at 0 |
| UF-12 | Add partner | Project → Split → Add partner → name, optional email | Partner listed at $0 |
| UF-13 | Percent split | Partner → Percent → basis (profit, net, gross) → % → preview → Save | Owner remainder updates |
| UF-14 | Formula split | Partner → Formula → type with variable chips, or pick a preset → live preview → 12-month test → Effective from → Save | New rule version |
| UF-15 | Change a split | Edit rule → new Effective from → Save | Past months keep the old rule |
| UF-16 | Losses and reimbursements | Project → Settings → Losses: carry, share, owner → Reimburse first on or off | Engine recalculates open months |

## Revenue and expenses day to day

| ID | Flow | Steps | Result |
| --- | --- | --- | --- |
| UF-17 | Check Home | Open app → Today and Your overview → switch metric, date range, granularity, compare, project | Numbers for any range |
| UF-18 | Customize cards | Edit → reorder or remove → Add → pick metric → Done | Layout saved |
| UF-19 | Explore a metric | Card → Explore or View more | Transactions filtered to that number |
| UF-20 | Search | Search or ⌘K → amount, customer, vendor, project | Jump to the row |
| UF-21 | Inspect a transaction | Row → drawer: gross, fees, tax, net, source link, project | Reassign or add a note |
| UF-22 | Add expense | Expenses → Add → amount, date, vendor, project or Shared, paid by, receipt → Save | Profit updates |
| UF-23 | Recurring expense | Add → Repeat monthly or yearly → Amortize on or off | Posts on its own |
| UF-24 | Import CSV | Import → upload bank CSV → map columns → preview → rules (vendor to project and category) → Import | Expenses added, rules saved |
| UF-25 | Allocate shared cost | Shared expense → Even, By revenue, Custom %, or Owner pays | Each project's shared cost updates |

## Month close, payouts, statements

| ID | Flow | Steps | Result |
| --- | --- | --- | --- |
| UF-26 | Close month | Reports → month marked Open → checks: 0 unmapped, no Over badge → Close | Month locked; allocations and statements frozen |
| UF-27 | Late refund | Refund arrives for a closed month → posted to next open month as Adjustment | Closed totals unchanged |
| UF-28 | Reopen month | Closed month → Reopen → re-auth → edit → Close | Audit entry written |
| UF-29 | Record payout | Payouts → Due → Record → amount (full or partial), date, method, proof → Save | Balance drops; status Paid or Partial |
| UF-30 | Share statement | Statement → Download PDF or Copy link | Partner gets a read-only view |
| UF-31 | Export for accountant | Reports → Export → date range → CSV of entries, expenses, allocations, payouts | Files downloaded |

## Cofounder access and edge cases

| ID | Flow | Steps | Result |
| --- | --- | --- | --- |
| UF-32 | Invite cofounder | Partner → Invite → email | Read-only access to their projects |
| UF-33 | Cofounder visit | Sign in → Home locked to their projects → Payouts → Statements | Sees only what's theirs |
| UF-34 | End a partnership | Partner → End → end date → final statement → settle balance | Partner archived |
| UF-35 | Negative month | Profit below 0 → loss rule applied → shown as carried loss | Nothing due that month |
| UF-36 | Other currency | Sale in EUR → converted at daily rate → original kept in the drawer | Totals in base currency |
| UF-37 | Notifications | Sync error, month ready to close, payout due → email and in-app | Fix from the link |
| UF-38 | Delete workspace | Settings → Data → Export → Delete → re-auth | Tokens revoked, data erased |

## Micro-entreprise (France)

| ID | Flow | Steps | Result |
| --- | --- | --- | --- |
| UF-39 | Turn on micro mode | Settings → Workspace → Status: Micro-entreprise → activity, monthly or quarterly, versement libératoire, ACRE → confirm rates | Contributions shown across the app |
| UF-40 | Mark Apple payment received | Revenue → Expected → Apple payment → bank amount and date → Save | Received revenue updated; any gap posted as an adjustment |
| UF-41 | Declare to URSSAF | Reports → Declarations → period → copy amounts per activity → declare on urssaf.fr → Mark declared with amount paid | Period done; reminder cleared |
| UF-42 | Threshold warning | Year-to-date received passes 80% of the revenue cap or VAT threshold → banner and email | Owner plans ahead |
| UF-43 | Export revenue log | Reports → Revenue log → year → CSV or PDF | Livre des recettes file |
| UF-44 | Yearly rate check | January banner → Rates → confirm or edit each → Save | New rates valid from Jan 1 |
| UF-45 | Partner invoice as proof | Payouts → Record → attach the partner's invoice → Save | Payout stored with its invoice |
