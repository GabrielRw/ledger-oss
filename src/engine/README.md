# Split engine

Pure TypeScript, no I/O, no floats, no `eval`. SPEC.md → Split engine is the contract; this file records the choices it left open.

| Step | Where |
|---|---|
| Formula text → tokens → AST | `tokenizer.ts`, `parser.ts` (500 characters max, only the SPEC grammar) |
| Unknown names, unknown functions, argument counts | `validate.ts` (returns every error with its span) |
| Evaluation over exact rationals | `evaluate.ts`, `functions.ts`, `rational.ts` |
| Month waterfall, loss rules, reimbursements, Over guard | `split.ts` |
| Rule versions by effective month, percent → formula | `rules.ts` |
| Largest-remainder rounding, pro-rata | `rounding.ts` |
| Presets | `presets.ts` |

## Choices

- **Units.** Inputs and outputs are minor units (`bigint`). Formulas see base-currency units as exact rationals, so `500` means 500.00 and `50%` means 0.5. Rounding happens once, after all partner rules ran.
- **Percent rules** become `basis * pct%`. Basis *profit* maps to `distributable` (profit after reimbursements and carried losses, floored at 0), the same number the "50/50 of profit" preset uses; *net* and *gross* map to themselves.
- **Rounding.** Partner shares and the owner's remainder are rounded together with the largest-remainder method so they add up to `distributable` exactly. Ties go to the earlier partner, the owner last.
- **Owner.** `owner = profit + partnerPaid − reimbursements − Σ partner shares`. It is negative in a loss month and when Over. Every month satisfies `Σ partner totals + owner = profit + partnerPaid` (`partnerPaid` is 0 unless Reimburse first is on).
- **Over** = partners' positive shares exceed `distributable`. A flag, never an exception, so the UI can show the badge and block closing.
- **`remaining`** = `distributable` minus the positive shares of earlier partners, floored at 0.
- **Reimburse first.** An expense a partner paid personally is in `expenses` (or `shared`) like any other, and listed again in `paidByPartner`. It never left the business's money, so the partner is paid back from profit plus those expenses; paid in full, what's left is exactly profit, and the expense counts once. A short month pays pro rata and carries the rest to the next month (`owedReimbursements`), and nothing is split until it is paid. Off, a partner's expense is an expense like any other and isn't paid back.
- **Carry forward** accumulates losses and offsets them against later profit before anything is shared. **Share losses** gives percent partners `pct × loss` (negative) in a loss month; formula partners are evaluated as usual with `distributable = 0`. **Owner absorbs** gives partners nothing in a loss month and carries nothing.
- **`month`** counts from the project's start month (first = 1). **`ytd_profit`** and **`lifetime_profit`** include the current month; `ytd_profit` resets each calendar year.
- **Micro mode** adds `received` and `contributions`; with *Contributions before split* on (the default), `profit = net − expenses − shared − contributions`.
- **Versions.** For each partner the active version with the latest effective-from wins. A closed month is recomputed from its stored formulas (`ResolvedRule` built from the allocation snapshot), never from current versions.
