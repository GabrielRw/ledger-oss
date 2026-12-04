# DESIGN.md — Ledger

Source of truth for every screen. Three screens anchor the design: **Home** ("Today" + "Your overview"),
the **date range picker**, and the **transactions** table. Sizes are in CSS px.
Anything marked *inferred* extends those three screens. If a case isn't covered here, follow the closest pattern below.

---

## 1. Rules

1. Numbers are the content. Words only name a number or an action.
2. One accent, only for what is clickable, selected, or "now".
3. Grays carry hierarchy. Don't add sizes or weights beyond §3.
4. Every metric uses the same anatomy: label → value → comparison → chart → footer.
5. No decoration: no gradients, illustrations, emoji, card borders or card shadows.
6. If a word can go, it goes (§8).

---

## 2. Color

```css
:root {
  /* surfaces */
  --bg:             #FFFFFF;
  --bg-group:       #F5F6F8;
  /* text, darkest → lightest */
  --text-strong:    #1A1B25;
  --text-title:     #30313D;
  --text:           #353A44;
  --text-label:     #414552;
  --text-subdued:   #545969;
  --text-secondary: #687385;
  --text-tertiary:  #87909F;
  --text-disabled:  #A3ACBA;
  /* accent */
  --accent:         #D7263D;
  --accent-text:    #B3122B;
  --accent-tint:    #FDF2F3;
  --accent-range:   #FBE4E7;
  /* charts */
  --chart-line:     #E5484D;
  --chart-compare:  #C0C8D2;
  /* lines */
  --border:         #D8DEE4;
  --border-subtle:  #EBEEF1;
  /* status */
  --success-bg: #CBF4C9;  --success-text: #0E6245;
  --neutral-bg: #EBEEF1;  --neutral-text: #545969;
  --warning-bg: #FCEDB9;  --warning-text: #A82C00;   /* inferred */
  --danger-bg:  #FFE7F2;  --danger-text:  #B3093C;   /* inferred */
  --focus: 0 0 0 3px rgba(215, 38, 61, .25);
}
```

| Token | Used for | Sampled |
|---|---|---|
| `--bg-group` | Card group behind overview cards; row hover | #F5F6F8 (flat) |
| `--text-strong` | Hero values: "$1,260.00", "$21.66" | #1A1B26 |
| `--text-title` | Page titles, card titles, table headers | #30313E |
| `--text` | Buttons, presets, month names, dates, inputs | #353A45 |
| `--text-label` | Card values, rail labels, form labels | #414553 |
| `--text-subdued` | Metric selector, chip labels, chevrons, "3:30 PM" | #545969–#575C6C |
| `--text-secondary` | Comparisons, footers, x-axis, weekdays, ⓘ icons | #6C7381–#6C7788 |
| `--text-tertiary` | Y-axis values | #9AA7B9 (thin text) |
| `--text-disabled` | Future dates, disabled controls | #8B97A7 (thin text) |
| `--accent` | Primary button, selected date, active nav pill, Today line + dot | #D7263D (white text 4.9:1) |
| `--accent-text` | Links, chip values, selected preset, in-range dates, active tab | #B3122B (7:1 on white) |
| `--accent-tint` | Selected preset row | #FDF2F3 |
| `--accent-range` | Date range band | #FBE4E7 |
| `--chart-line` | Overview card lines | #E5484D |
| `--chart-compare` | Previous-period dashes | #C2C9D5 |
| `--border` | Dividers, inputs, buttons, popover, card gridlines | #DAE0E5 / #DFE4E9 |
| `--border-subtle` | Chips, rail divider, Today gridlines, table rows | #ECEFF2 / #EEEFF2 |
| `--success-*` | "Succeeded ✓" badge | ≈#CBF4C9 |

Light theme only. Never color a number red; a minus sign carries the sign.

---

## 3. Type

Font: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Ubuntu, sans-serif`.
All amounts, dates and times: `font-variant-numeric: tabular-nums`. Body: `-webkit-font-smoothing: antialiased`.

| Role | Size / line | Weight | Color | Example |
|---|---|---|---|---|
| Page title | 28 / 36 | 700 | title | Today · Your overview · Transactions |
| Hero value | 20 / 28 | 400 | strong | $1,260.00 (Today, rail) |
| Card value | 20 / 28 | 600 | label | $1,221.66 |
| Popover heading | 16 / 24 | 600 | text | September 2025 |
| Sidebar title | 16 / 24 | 700 | title | Revenue |
| Card title | 14 / 20 | 600 | title | Net volume |
| Label | 14 / 20 | 500 | label | Owed · Start |
| Metric selector | 14 / 20 | 400 | subdued | Gross volume ▾ |
| Body | 14 / 20 | 400 | text | Presets, dates, cells |
| Button | 14 / 20 | 600 | text, or #FFF on accent | Add · Edit · Apply |
| Link | 14 / 20 | 500 | accent-text | View · View more |
| Meta | 14 / 20 | 400 | secondary | $0.00 previous period · Updated 3:28 PM |
| Small | 12 / 16 | 400 | secondary (timestamps: subdued) | Sep 30 · Su Mo Tu · 3:30 PM |
| Chip | 12 / 16 | 600 | subdued label, accent-text value | Date range │ Last 7 days |
| Axis value | 12 / 16 | 400 | tertiary | $1.5K |
| Table header | 11 / 16 | 600, UPPERCASE, +0.04em | title | AMOUNT |
| Badge | 12 / 16 | 500 | per variant | Succeeded ✓ |
| Formula | 13 / 20 | 400, `ui-monospace, Menlo, monospace` | text | `distributable * 50%` (*inferred*) |

---

## 4. Space, radius, elevation, motion

**Grid** 4 px. Steps: 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48.

| Thing | Value |
|---|---|
| Page side padding | 32 (*inferred*, crop hides it) |
| Content max width | 1280 |
| Title → divider | 16, divider 1 px `--border` |
| Section → section | 48 |
| Section title → filter bar | 24 |
| Filter bar → card group | 24 |
| Card group | padding 8, gap 8, radius 12, `--bg-group` |
| Card | padding 20, radius 6, `--bg`, no border, no shadow |
| Chip | height 24, padding 0 10, gap between chips 8 |
| Button, input | height 28, radius 6 |
| Popover | radius 12, padding 24 |
| Badge, checkbox, preset row | radius 4 |
| Pill: nav item, chip, date circle, range band | radius 999 |

**Elevation**

| Level | CSS |
|---|---|
| Flat (cards) | none |
| Button | `border: 1px solid var(--border); box-shadow: 0 1px 1px rgba(64,68,82,.16);` |
| Primary button | `background: var(--accent); box-shadow: 0 1px 1px rgba(0,0,0,.12);` |
| Popover, drawer, tooltip | `border: 1px solid var(--border-subtle); box-shadow: 0 15px 35px rgba(49,49,93,.10), 0 5px 15px rgba(0,0,0,.08);` |

**Motion** (*inferred*): popover and drawer fade + 4 px slide, 120 ms ease-out; nothing animates on page load; respect `prefers-reduced-motion`.

**Breakpoints**: overview cards 3 per row ≥ 1100 px, 2 per row ≥ 720 px, else 1. Today rail stacks under the chart below 960 px.

---

## 5. Layout

**App shell** (transactions pattern)

```
(●) Studio ▾      [⌕ Search                              ]                (A)
 Home  (Revenue)  Expenses  Projects  Payouts  Reports
┌───────────────┬─────────────────────────────────────────────────────────────┐
│ Revenue       │ Transactions                                                │
│▌Transactions  │ Succeeded   Refunded   Disputed   All                       │
│ Subscriptions │ ━━━━━━━━━──────────────────────────────────────────────     │
│ Unmapped   3  │ (Date range │ All time ▾) (Project │ All ▾) (Source │ All ▾)│
│               │ ☐  AMOUNT          STATUS        PROJECT   SOURCE     DATE  │
│               │ ☐  $4.99 USD       Succeeded ✓   Habit     App Store  Oct 6 │
└───────────────┴─────────────────────────────────────────────────────────────┘
```

Top bar 56 · nav row 44 · sidebar 200 · sidebar only on Revenue, Expenses, Settings.

**Home** (Home)

```
Today
──────────────────────────────────────────────────────────────────────────────
Gross volume ▾    Yesterday ▾                            │ Owed           View
$1,260.00         $0.00                                  │ $412.50
3:30 PM                                                  │ 2 partners
┆   ┆   ┆   ┆   ┆   ┆  ╭────────────●   ┆   ┆   ┆   ┆    │────────────────────
┆   ┆   ┆   ┆   ┆   ┆ ╱┆   ┆   ┆   ┆   ┆   ┆   ┆   ┆     │ Payouts        View
──────────────────────╯                                  │ —
12:00 AM                                       11:59 PM  │

Your overview
(Date range │ Last 7 days ▾) (Daily ▾) (⊗ Compare │ Previous period ▾) (Project │ All ▾)   [+ Add] [⚙ Edit]
╭────────────────────────────────────────────────────────────────╮
│ ╭──────────────────────────────╮ ╭────────────╮ ╭────────────╮ │
│ │ Gross volume ⓘ     [Explore] │ │ Net volume │ │ Profit     │ │
│ │ $1,260.00                    │ │ $1,221.66  │ │ $1,105.00  │ │
│ │ $0.00 previous period        │ │            │ │            │ │
│ │ ────────────────────── $1.5K │ │            │ │            │ │
│ │ ────────────────────── $1.0K │ │      …     │ │      …     │ │
│ │ ────────────────────── $500  │ │            │ │            │ │
│ │ ──────────────────╱─── $0    │ │            │ │            │ │
│ │ Sep 30               Oct 6   │ │            │ │            │ │
│ │ Updated 3:28 PM    View more │ │            │ │            │ │
│ ╰──────────────────────────────╯ ╰────────────╯ ╰────────────╯ │
╰────────────────────────────────────────────────────────────────╯
```

Cards sit in 3 equal columns; row two is Expenses · Your take · MRR.
Today block: `grid-template-columns: 2fr 1fr; gap: 40px`. Two metrics side by side, 192 px apart.

---

## 6. Components

### Top bar and nav (transactions)
- **Workspace switcher**: 28 px round logo · name 14/20 600 `--text-title` · chevron 12 `--text-subdued`.
- **Search**: height 28, radius 6, `--bg`, 1 px `--border`, ⌕ icon 12, placeholder "Search" `--text-secondary`. Opens on `/` or ⌘K.
- **Nav pills**: 14/20 600 `--text`, height 28, padding 0 12. Active: `--accent` fill, `#FFF` text. Hover: `--bg-group`.

### Sidebar (transactions)
Title 16/24 700. Items 14/20 400 `--text`, height 28; nested items indent 12. Active: `--accent-text` 600 + 2 px `--accent` bar on the left edge. Counts (e.g. Unmapped 3) right-aligned, 12/16 `--text-secondary`.

### Page title + divider (Home)
28/36 700 `--text-title`, then 16 gap, 1 px `--border` full width.

### Today metric (Home)
- Selector: label 14/20 400 `--text-subdued` + chevron 12. Options: Gross volume · Net volume · Profit.
- Value: 20/28 400 `--text-strong`.
- Timestamp: 12/16 `--text-subdued`.
- Comparison metric (Yesterday ▾): same layout, label and value in `--text-secondary`.

### Intraday chart (Home)
- Plot height 112, full column width.
- Line 1 px `--accent`; end dot 6 px `--accent` at "now"; nothing drawn after now.
- Vertical gridline each hour, 1 px `--border-subtle`; no y-axis.
- X labels at the ends only: "12:00 AM", "11:59 PM", 12/16 `--text-secondary`.
- Optional note top-right, 12/16 `--text-secondary`, only when data is partial: "Syncing".

### Rail item (Home)
Label 14/20 500 `--text-label`, "View" link right-aligned on the same row · value 20/28 400 `--text-strong` · caption 12/16 `--text-secondary`.
Empty value = "—" in `--text-secondary`. Items separated by 1 px `--border-subtle` with 24 above and below.

### Threshold meter (micro mode, *inferred* from the Home tokens)
Lives in an overview card in place of the chart: value 20/28 600 `--text-label` ("€41,200"), caption 14/20 `--text-secondary` ("49% of €83,600 cap"), then a 4 px bar, radius 999, track `--border-subtle`, fill `--accent`.
At 80% the fill turns `--warning-text`, at 100% `--danger-text`. No percentage label on the bar itself.

### Filter chip (Home)
- Pill, height 24, 1 px `--border-subtle`, padding 0 10.
- `[⊗] Label │ Value ▾`: label 12/16 600 `--text-subdued` · 1×12 px divider `--border` with 8 px each side · value 12/16 600 `--accent-text` · chevron 12 `--text-secondary`.
- Value-only chip ("Daily ▾") drops label and divider.
- ⊗ (14 px, `--text-secondary`) appears only on removable chips (Compare) and removes the comparison.
- Click opens a popover menu anchored 8 px below.

### Buttons (Home, date picker)
| Kind | Spec |
|---|---|
| Secondary | height 28, padding 0 10, radius 6, `--bg`, Button elevation, 14/20 600 `--text`, optional leading icon 12–14 with gap 6 ("+ Add", "⚙ Edit", Explore) |
| Primary | same size, `--accent` fill, `#FFF` text, primary elevation ("Apply") |
| Link | 14/20 500 `--accent-text`, no underline; hover underline |
| Icon only | 28 × 28, same as secondary; must have a tooltip |

One primary button per view.

### Overview card (Home)
```
Title ⓘ                       [Explore]
Value
Comparison
chart (gridlines, line, dashes, y labels right)
first date                    last date
Updated 3:28 PM               View more
```
- Title 14/20 600 `--text-title` + ⓘ 12 `--text-secondary` (tooltip ≤ 12 words).
- Value 20/28 600 `--text-label`, 4 below title.
- Comparison 14/20 `--text-secondary`: "{value} previous period". Hidden when Compare is off.
- Chart, 16 below: plot 226 tall; 4 horizontal gridlines (0, ⅓, ⅔, max) 1 px `--border`; line 2 px `--chart-line`, no fill, no points; previous period 1.5 px `--chart-compare`, dash 4 4; y labels right side 12/16 `--text-tertiary`, compact ($1.5K, $1.0K, $500, $0); x labels first and last only, 12/16 `--text-secondary`, 12 below plot.
- Footer, 16 below: "Updated {time}" 14/20 `--text-secondary` left, "View more" link right.
- Hover on chart (*inferred*): vertical 1 px `--border` guide + tooltip (popover elevation, radius 6, padding 8 12: date 12/16 `--text-secondary`, value 14/20 600 `--text-title`, previous value under it).
- "+ Add" opens a metric menu; "Edit" switches cards to drag + remove (×) mode with Done.

### Date range popover (date picker)
```
╭──────────────────────────────────────────────────────────────────────╮
│ Today          Start [09 / 30 / 2025]    End [10 / 06 / 2025]        │
│▐Last 7 days▌                                                         │
│ Last 4 weeks    ‹   September 2025 ▾         October 2025 ▾    ›     │
│ Last 6 months   Su Mo Tu We Th Fr Sa       Su Mo Tu We Th Fr Sa      │
│ Last 12 months  …               (30)               ░1 ░2 ░3 ░4       │
│ Month to date                              ░5 (6)  7  8  9 10 11     │
│ Quarter to date                                                      │
│ Year to date                                                         │
│ All time                                         [Clear] [Apply]     │
╰──────────────────────────────────────────────────────────────────────╯
```
- Width 760, popover elevation, radius 12, padding 24, opens 8 below its chip.
- Presets: column 160 wide, rows 28 tall, 14/20 `--text`; selected: `--accent-tint` fill, radius 4, `--accent-text` 600.
- Start / End: label 14/20 500 `--text-label`, field height 28, radius 6, 1 px `--border`, segments "MM / DD / YYYY" 14/20 `--text`.
- Months side by side, gap 48. Header "Month YYYY ▾" 16/24 600 centred; ‹ › chevrons 16 `--text-subdued` at the outer edges.
- Weekdays 12/16 `--text-secondary`. Day cells 40 × 40, numbers 14/20 `--text`.
- Start and end day: 32 px circle `--accent`, `#FFF` 600.
- Days between: 32 px tall `--accent-range` band, numbers `--accent-text`; band ends rounded at each row edge and at the start/end circles.
- Future days: `--text-disabled`, not clickable.
- Footer right: Clear (secondary), Apply (primary), gap 8. Apply closes; Esc and click-outside cancel.

### Tabs (transactions)
14/20 500 `--text-secondary`, gap 24, row bottom 1 px `--border-subtle`. Active: `--accent-text` 600 + 2 px `--accent` underline over the bottom border.

### Table (transactions)
- Header row 32 tall: 11/16 600 UPPERCASE +0.04em `--text-title`; 1 px `--border-subtle` under.
- Rows 36 tall, 1 px `--border-subtle` dividers, hover `--bg-group`, whole row clickable → detail drawer.
- Columns: checkbox 14 · Amount (14/20 600 `--text-title` + currency code 14/20 400 `--text-secondary`) · Status badge · text columns 14/20 `--text`, truncated with ellipsis · Date 14/20 `--text-secondary`.
- Amounts align right when the column holds only numbers; the transactions page's "amount + code" column stays left-aligned.
- Selecting rows swaps the filter row for a bulk bar: "{n} selected" + secondary buttons.

### Status badge (transactions)
Height 20, padding 0 6, radius 4, 12/16 500, trailing icon 12 with gap 4.

| Variant | Colors | Labels |
|---|---|---|
| Success | `--success-*`, ✓ | Succeeded · Paid · Closed · Connected · Received · Declared |
| Neutral | `--neutral-*` | Refunded · Open · Partial · Syncing · Expected |
| Warning | `--warning-*` | Due · Expired · Adjustment |
| Danger | `--danger-*` | Failed · Disputed · Over · Error |

### Checkbox (transactions)
14 × 14, radius 4, 1 px `--chart-compare` border (#C0C8D2). Checked: `--accent` fill, white ✓.

### Inputs (date picker fields; rest *inferred*)
Height 28, radius 6, 1 px `--border`, padding 0 8, 14/20 `--text`. Focus: border `--accent` + `--focus`. Error: border `--danger-text` + message 12/16 `--danger-text` under the field. Select = input + chevron 12.

### Formula field (*inferred*, built from the above)
Input in `Formula` type (§3), min height 28, grows to 3 lines.
Variable chips under it: height 20, radius 4, `--accent-tint`, 12/16 600 `--accent-text`; click inserts the variable.
Preview line under the chips: "This month" 12/16 `--text-secondary` + amount 14/20 600 `--text-title`.

### Drawer and modal (*inferred*)
Drawer: right side, 480 wide, popover elevation, padding 24; title 20/28 700 `--text-title`; close × top-right; footer buttons right-aligned.
Modal: centred, 480 wide, radius 12, same header and footer. Used only for confirmations (Close month, Disconnect, Delete).

### Toast (*inferred*)
Bottom-left, `--text-title` fill, `#FFF` 14/20 500, radius 6, padding 8 12, 4 s. Text = past tense of the action ("Saved").

### Icons
12 px inline (chevrons, ⓘ, +), 14 px in buttons, 16 px for ‹ ›. Stroke 1.5, `currentColor`.
Lucide names: ChevronDown, ChevronLeft, ChevronRight, Info, Plus, Settings, Binoculars, CircleX, Search, Check, X.
Source logos in tables (Stripe, App Store, Play Store) 16 px, no label beside them in dense views.

---

## 7. Screen notes

- **Home**: rail = Owed (caption "{n} partners"), Payouts (last recorded payout or "—"). Micro mode adds To declare (estimated contributions for the open period, caption "Due Oct 31"). Micro mode cards count by sale date, so sales show before the store pays: Gross volume, Net volume, Contributions (estimated on those sales), After URSSAF (net − contributions), Expenses ("Charges" in French), Profit (before URSSAF: what partners split), Your take (after URSSAF, which is the owner's alone), MRR. Declarations, thresholds and the revenue log stay on revenue received. A partner's view never shows URSSAF. Default cards: Gross volume, Net volume, Profit, Expenses, Your take, MRR. Extra via Add: New customers, Refunds, Fees, Partner share.
- **Revenue**: sidebar Transactions · Subscriptions · Unmapped. Tabs Succeeded · Refunded · Disputed · All.
- **Expenses**: sidebar Expenses · Recurring · Rules · Import. Tabs All · Shared · Unassigned. Add, Import buttons top-right.
- **Projects**: table NAME · MRR · NET · PROFIT · SPLIT ("You 50 · Sam 50"). Detail = page title + overview cards + tabs Transactions · Expenses · Split · Settings.
- **Partner cards**: Home (all projects, or one project) adds, after its cards, two per partner of the projects shown, summed across them: To pay {partner} (their split total for the range) and {partner} keeps (that × (1 − their Rate), only once Settings → Partners has their Rate). Never in a partner's own view.
- **Split**: table PARTNER · RULE · THIS MONTH · OWED; rule cell shows the formula in `Formula` type. Row → drawer with Percent | Formula switch. Below it, one row per month of the page's date range (widened to whole months, newest first): PERIOD · GROSS · NET · PROFIT · each partner's share · You. The first row totals the range and is labeled with the range's name ("All time"). Its header groups the columns: "What {project} made" over GROSS · NET · PROFIT, "Where the profit goes" over each partner, URSSAF (YOU) in micro mode, YOU KEEP and a bar showing each part's share of profit (partners, URSSAF, you). URSSAF is the owner's alone, so You (here and in the table above) is after it. A month's row opens a drawer that walks it top to bottom: Customers paid, Refunds, Fees, Tax, You receive (net), Expenses, Profit, Expenses paid by partners, "{partner}, {rule}" per partner, "Your URSSAF, {rate} of {amount}", You keep; subtotals bold, each step signed.
- **Payouts**: tabs Due · Paid · All; primary "Record".
- **Reports**: one row per month with Open/Closed badge; row actions Close, Statements, Export. Micro mode adds sidebar items Declarations and Revenue log.
- **Micro settings**: Settings → Workspace shows Status, Activity, Declaration and a rates table (RATE · VALID FROM) with one Confirm button each January.
- **Onboarding**: one centred column 480 wide, one step per screen, one primary button.
- **Partner view**: same Home, Project chip locked to their projects, no Add/Edit.

---

## 8. Copy

### Budgets
| Element | Max |
|---|---|
| Nav item, tab, chip label, column header | 2 words |
| Button | 1 verb (+ icon); 2 words only for "Add partner", "Connect Stripe" |
| Caption under a value | 3 words |
| Tooltip (ⓘ) | 12 words; the only place for definitions |
| Empty table | 2 words + 1 button ("No payouts" [Record]) |
| Empty value | "—" |
| Error | what failed + the fix, 6 words ("Stripe disconnected. Reconnect") |
| Toast | past tense of the button: Saved · Recorded · Closed · Connected |

Never: Welcome, Please, Oops, Successfully, "!", helper paragraphs, text under fields that a placeholder or ⓘ can carry.
Sentence case everywhere; UPPERCASE only for table headers (transactions).

### Formats
| Thing | Format |
|---|---|
| Money value | $1,260.00 (always 2 decimals) |
| Money on axes | $1.5K · $1.0K · $500 · $0 |
| Negative | −$12.00 (U+2212) |
| Other currency in tables | €40.00 EUR |
| Date | Oct 6 · Oct 6, 2025 (other years) · Sep 30 – Oct 6 |
| Time | 3:28 PM |
| Date field | 09 / 30 / 2025 |
| Percent, split | 50% · You 50 · Sam 50 |
| Count | 2 partners · 3 unmapped |
| Locale | Follows the workspace. en-US: €1,260.00 · Oct 6. fr-FR: 1 260,00 € · 6 oct. |

### Lexicon (one word per idea)
Gross volume · Net volume · Expenses · Profit · Your take · Owed · Payout · Partner · Project · Split · Rule · Shared · Unmapped · Source · Statement · MRR.
Micro mode: Received · Contributions · Declaration · Revenue cap · VAT threshold · Revenue log.
Use "Partner" in the UI, not cofounder, revenue share, payee or member.

### Languages
English and French. Settings → Workspace → Language (owner) sets the workspace's language for everyone who reads it, partners and shared statement links included, and with it the formats (fr-FR: `1 234,56 €`, `11 oct. 2026`). The deck below is English; `src/lib/copy.fr.ts` holds French key for key (a test checks the shape), in vouvoiement, with French typography (a space before % and :). Emails follow the recipient's workspace. CSV exports keep English column names, for spreadsheets.

### Copy deck (every string the UI may show)
| Screen | Strings |
|---|---|
| Shell | Home · Revenue · Expenses · Projects · Payouts · Reports · Search · Settings · Sign out |
| Home | Today · Gross volume · Net volume · Profit · Yesterday · Same day last week · Owed · {n} partners · Payouts · View · Syncing · Your overview |
| Filters | Date range · Daily · Weekly · Monthly · Compare · Previous period · Previous year · Project · Source · All |
| Cards | Add · Edit · Done · Explore · View more · Updated {time} · {value} previous period · Your take · MRR · New customers · Refunds · Fees · Partner share · To pay {partner} · {partner} keeps |
| Date picker | Today · Last 7 days · Last 4 weeks · Last 6 months · Last 12 months · Month to date · Quarter to date · Year to date · All time · Start · End · Clear · Apply |
| Revenue | Transactions · Subscriptions · Unmapped · Succeeded · Refunded · Disputed · All · AMOUNT · STATUS · PROJECT · SOURCE · DESCRIPTION · DATE · Assign · Always |
| Expenses | Recurring · Rules · Import · Shared · Unassigned · CATEGORY · PAID BY · VENDOR · Repeat · Amortize · Receipt · Even · By revenue · Custom · Owner pays |
| Projects | New · NAME · NET · PROFIT · SPLIT · Overview · Split · Settings · Archive |
| Split | PARTNER · RULE · THIS MONTH · OWED · PERIOD · GROSS · NET · PROFIT · URSSAF (YOU) · YOU KEEP · What {project} made · Where the profit goes · Customers paid · You receive (net) · Expenses paid by partners · {partner}, {rule} · {percent}% of {basis} · Your URSSAF, {rate} of {amount} · You keep · Rate · Add partner · Percent · Formula · Basis · Effective from · This month · Test · Save · Over |
| Losses | Carry forward · Share losses · Owner absorbs · Reimburse first |
| Presets | 50/50 of profit · 30% of net revenue · Owner recoups first 500 · Tiered · Retainer + bonus · Capped · Drops after year one |
| Date fields | DD · MM · YYYY |
| Accessibility | Close · Select all · Select row · Primary |
| Language | Language · English · Français |
| Payouts | Due · Paid · Partial · Record · PERIOD · Method · Proof · No payouts |
| Reports | Open · Closed · Close · Reopen · Statements · Export · Adjustment |
| Settings | Sources · Workspace · Partners · Rules · Security · Data · Delete workspace |
| Sources | Connect · Reconnect · Disconnect · Connected · Syncing · Expired · Error · Use a key · Copy · Apple Small Business Program since |
| Micro mode | Micro-entreprise · Company · Status · Activity · Services BNC · Services BIC · Sales BIC · Monthly · Quarterly · Versement libératoire · ACRE · Rates · RATE · VALID FROM · Confirm · Received · Expected · Mark received · Contributions · After URSSAF · To declare · Due {date} · Declarations · Mark declared · Declared · Revenue cap · VAT threshold · Revenue log · Invoice |
| Onboarding | Connect Stripe · Connect RevenueCat · Projects · Splits · Skip · Done |
| Toasts, errors | Saved · Recorded · Closed · Reopened · Connected · Stripe disconnected · RevenueCat disconnected · Reconnect · Rules exceed profit · Sync failed · Retry |

### Tooltips (ⓘ)
| Metric | Text |
|---|---|
| Gross volume | Sales before refunds, fees and taxes. |
| Net volume | Gross volume minus refunds, fees and taxes. |
| Profit | Net volume minus expenses and shared costs. |
| Your take | What's left for you after partner splits. |
| Owed | Partner shares not paid out yet. |
| MRR | Monthly recurring revenue from active subscriptions. |
| Received | Money that reached your accounts this period. |
| Contributions | Estimated URSSAF contributions on these sales, at your rates. |
| After URSSAF | Net volume minus estimated contributions. |
| To pay {partner} | Their share for this period, to invoice you. |
| {partner} keeps | Their share after their own rate. |
| To declare | Estimated contributions for the open declaration period. |
| Revenue cap | Yearly micro-entreprise ceiling, on received revenue. |
| VAT threshold | Above it, you must charge VAT. |

---

## 9. Do / Don't

| Do | Don't |
|---|---|
| Show a number where a sentence would go | Explain a screen with a paragraph |
| Use `--accent-text` only on clickable or selected things | Color labels or headings with the accent |
| Keep cards flat on `--bg-group` | Add borders or shadows to cards |
| Show "—" when there's nothing yet | Show $0.00 for data that hasn't synced |
| Put definitions in ⓘ tooltips | Add helper text under every field |
| Reuse the chip for every filter | Build a new filter control per screen |

---

## 10. Brand

- No Stripe logo or wordmark anywhere except the "Connect Stripe" button, which follows Stripe's brand guidelines.
