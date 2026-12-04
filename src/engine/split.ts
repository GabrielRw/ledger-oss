import { FormulaError } from "./errors";
import { compile, evaluateAmount, type CompiledFormula, type Scope } from "./evaluate";
import { monthNumber, parseMonth, type MonthKey } from "./months";
import { Rational } from "./rational";
import { allocateExactly, minorToUnits, proRata } from "./rounding";
import { ruleFormula, rulesForMonth, type RuleSpec, type RuleVersion } from "./rules";

/*
 * The split engine (SPEC.md → Split engine). Each month, per project:
 *   1. start from profit
 *   2. reimburse first, if on
 *   3. apply the loss rule
 *   4. floor at 0 → distributable
 *   5. partner rules in order, each ≥ 0
 *   6. the owner gets the remainder
 *   7. largest-remainder rounding so allocations add up exactly
 * Every figure in and out is minor units (bigint). Formulas see base-currency
 * units as exact rationals and are rounded once, here, at the end.
 */

export type LossRule = "carry_forward" | "share_losses" | "owner_absorbs";

/** One month's numbers for a project, in minor units. Refunds, fees and taxes are magnitudes. */
export type MonthFigures = {
  gross: bigint;
  refunds: bigint;
  fees: bigint;
  taxes: bigint;
  expenses: bigint;
  shared: bigint;
  mrr: bigint;
  /** Micro mode only. */
  received?: bigint;
  contributions?: bigint;
  /** Expenses partners paid personally this month, by partner id (Reimburse first). */
  paidByPartner?: Readonly<Record<string, bigint>>;
};

export type ProjectSettings = {
  startMonth: MonthKey;
  lossRule: LossRule;
  reimburseFirst: boolean;
  /** Workspace regime is micro-entreprise: adds `received` and `contributions`. */
  micro: boolean;
  /** Minor-unit digits of the base currency: 2 for EUR and USD, 0 for JPY. */
  minorDigits: number;
};

/** What one month hands to the next. */
export type CarriedState = {
  carriedLoss: bigint;
  /** Micro mode: what `available` fell short by, carried to the next months (expenses and the owner's contributions). */
  carriedShortfall: bigint;
  owedReimbursements: Readonly<Record<string, bigint>>;
  lifetimeProfit: bigint;
  ytdProfit: bigint;
  ytdYear: number | null;
};

export const INITIAL_STATE: CarriedState = {
  carriedLoss: 0n,
  carriedShortfall: 0n,
  owedReimbursements: {},
  lifetimeProfit: 0n,
  ytdProfit: 0n,
  ytdYear: null,
};

/** A rule as it applies in one month: a version, or a stored snapshot of one. */
export type ResolvedRule = {
  partnerId: string;
  ruleVersionId: string;
  position: number;
  rule: RuleSpec;
};

export type PartnerAllocation = {
  partnerId: string;
  ruleVersionId: string;
  /** The formula that ran, for the period's rule snapshot. */
  formula: string;
  /** From the rule. Negative only under Share losses in a loss month. */
  share: bigint;
  reimbursement: bigint;
  total: bigint;
};

export type MonthResult = {
  month: MonthKey;
  monthNumber: number;
  net: bigint;
  profit: bigint;
  /** Reimburse first: this month's expenses partners paid personally, counted back into the pool. */
  partnerPaid: bigint;
  reimbursed: bigint;
  lossOffset: bigint;
  distributable: bigint;
  /** Micro mode: profit after the owner's contributions, less what earlier months fell short by; never below 0. 0 outside micro mode. */
  available: bigint;
  partners: PartnerAllocation[];
  /** The owner's take: profit + partnerPaid − reimbursements − partner shares. Negative when Over or in a loss month. */
  owner: bigint;
  /** Partner shares exceed what's distributable; the owner's remainder is negative. Blocks closing. */
  over: boolean;
  state: CarriedState;
};

/** A formula failed for a partner. Carries the FormulaError and who it belongs to. */
export class RuleError extends Error {
  readonly partnerId: string;
  readonly ruleVersionId: string;
  readonly month: MonthKey;
  override readonly cause: FormulaError;

  constructor(partnerId: string, ruleVersionId: string, month: MonthKey, cause: FormulaError) {
    super(`${month} · ${partnerId}: ${cause.message}`);
    this.name = "RuleError";
    this.partnerId = partnerId;
    this.ruleVersionId = ruleVersionId;
    this.month = month;
    this.cause = cause;
  }
}

const compiled = new Map<string, CompiledFormula>();

function compileCached(source: string, micro: boolean): CompiledFormula {
  const key = `${micro ? "m" : "c"}:${source}`;
  let c = compiled.get(key);
  if (!c) {
    c = compile(source, micro);
    compiled.set(key, c);
  }
  return c;
}

function nonNegative(x: bigint): bigint {
  return x < 0n ? 0n : x;
}

/** Computes one month. `rules` are the rules in force (see rulesForMonth), `state` what the previous month left. */
export function computeMonth(
  project: ProjectSettings,
  month: MonthKey,
  figures: MonthFigures,
  rules: readonly ResolvedRule[],
  state: CarriedState = INITIAL_STATE,
): MonthResult {
  const units = (x: bigint) => minorToUnits(x, project.minorDigits);
  const scale = Rational.of(10n ** BigInt(project.minorDigits));

  // 1. Profit
  const net = figures.gross - figures.refunds - figures.fees - figures.taxes;
  const contributions = project.micro ? (figures.contributions ?? 0n) : 0n;
  // Micro mode: URSSAF is the owner's alone (they declare all of it), so partners split profit
  // before contributions; the owner's After URSSAF is their remainder minus contributions.
  const profit = net - figures.expenses - figures.shared;

  // 2. Reimburse first. What partners paid personally is in `expenses`, yet it never left the
  //    business's money: the pool to pay them back from is profit plus those expenses. Paid in
  //    full, what's left is exactly profit; a short month pays pro rata and carries the rest.
  const owed: Record<string, bigint> = { ...state.owedReimbursements };
  const reimbursements: Record<string, bigint> = {};
  let reimbursed = 0n;
  let partnerPaid = 0n;
  if (project.reimburseFirst) {
    for (const [partnerId, amount] of Object.entries(figures.paidByPartner ?? {})) {
      if (amount > 0n) {
        owed[partnerId] = (owed[partnerId] ?? 0n) + amount;
        partnerPaid += amount;
      }
    }
    const ids = Object.keys(owed).filter((id) => (owed[id] ?? 0n) > 0n);
    const totalOwed = ids.reduce((sum, id) => sum + (owed[id] ?? 0n), 0n);
    const available = nonNegative(profit + partnerPaid);
    if (totalOwed > 0n) {
      const paid = totalOwed <= available ? ids.map((id) => owed[id] ?? 0n) : proRata(available, ids.map((id) => owed[id] ?? 0n));
      ids.forEach((id, i) => {
        const p = paid[i] ?? 0n;
        if (p > 0n) reimbursements[id] = p;
        reimbursed += p;
        const left = (owed[id] ?? 0n) - p;
        if (left > 0n) owed[id] = left;
        else delete owed[id];
      });
    }
  }
  const afterReimbursement = profit + partnerPaid - reimbursed;

  // Micro mode's `available`: what's left after the owner's contributions too. A month where that
  // goes below 0 (an expense, or contributions on revenue that only repaid one) carries the whole
  // shortfall forward, so it is repaid before anything is shared again.
  let carriedShortfall = state.carriedShortfall;
  let available = 0n;
  if (project.micro) {
    const a = afterReimbursement - contributions - carriedShortfall;
    available = a > 0n ? a : 0n;
    carriedShortfall = a < 0n ? -a : 0n;
  }

  // 3–4. Loss rule, floor at 0
  let carriedLoss = state.carriedLoss;
  let lossOffset = 0n;
  let distributable: bigint;
  let lossToShare = 0n; // Share losses: the negative amount percent partners take their share of
  switch (project.lossRule) {
    case "carry_forward":
      if (afterReimbursement < 0n) {
        carriedLoss += -afterReimbursement;
        distributable = 0n;
      } else {
        lossOffset = carriedLoss < afterReimbursement ? carriedLoss : afterReimbursement;
        carriedLoss -= lossOffset;
        distributable = afterReimbursement - lossOffset;
      }
      break;
    case "share_losses":
      distributable = nonNegative(afterReimbursement);
      lossToShare = afterReimbursement < 0n ? afterReimbursement : 0n;
      break;
    case "owner_absorbs":
      distributable = nonNegative(afterReimbursement);
      break;
  }

  // Running totals the formulas can see (this month included)
  const { year } = parseMonth(month);
  const ytdProfit = (state.ytdYear === year ? state.ytdProfit : 0n) + profit;
  const lifetimeProfit = state.lifetimeProfit + profit;

  const base = new Map<string, Rational>([
    ["gross", units(figures.gross)],
    ["refunds", units(figures.refunds)],
    ["fees", units(figures.fees)],
    ["taxes", units(figures.taxes)],
    ["net", units(net)],
    ["expenses", units(figures.expenses)],
    ["shared", units(figures.shared)],
    ["profit", units(profit)],
    ["distributable", units(distributable)],
    ["mrr", units(figures.mrr)],
    ["month", Rational.of(monthNumber(project.startMonth, month))],
    ["ytd_profit", units(ytdProfit)],
    ["lifetime_profit", units(lifetimeProfit)],
  ]);
  if (project.micro) {
    base.set("received", units(figures.received ?? 0n));
    base.set("contributions", units(contributions));
    base.set("available", units(available));
  }

  // 5. Partner rules in order
  const ordered = [...rules].sort((a, b) => a.position - b.position || a.partnerId.localeCompare(b.partnerId));
  const shares: Rational[] = []; // exact, in units
  const formulas: string[] = [];
  let taken = Rational.ZERO; // positive shares so far, for `remaining`
  const distributableUnits = units(distributable);
  for (const r of ordered) {
    const formula = ruleFormula(r.rule);
    formulas.push(formula);
    let share: Rational;
    if (lossToShare < 0n && r.rule.type === "percent") {
      // Share losses: percent partners take their share of the loss, lowering their balance.
      share = units(lossToShare).mul(Rational.parse(r.rule.percent)).div(Rational.of(100));
    } else {
      const remaining = Rational.max(distributableUnits.sub(taken), Rational.ZERO);
      const scope: Scope = new Map(base).set("remaining", remaining);
      try {
        share = evaluateAmount(compileCached(formula, project.micro), scope);
      } catch (e) {
        if (e instanceof FormulaError) throw new RuleError(r.partnerId, r.ruleVersionId, month, e);
        throw e;
      }
    }
    shares.push(share);
    if (share.gt(Rational.ZERO)) taken = taken.add(share);
  }

  // 6–7. Owner remainder, then exact-cent rounding across partners and owner
  const target = lossToShare < 0n ? afterReimbursement : distributable; // what the shares and the owner split
  const shareCents = shares.map((s) => s.mul(scale));
  const sumShares = shareCents.reduce((a, b) => a.add(b), Rational.ZERO);
  const ownerExact = Rational.of(target).sub(sumShares);
  const rounded = allocateExactly(target, [...shareCents, ownerExact]);
  const ownerRounded = rounded[rounded.length - 1] as bigint;
  const owner = ownerRounded + (afterReimbursement - target);
  // Over: what partners take (never what they are charged) exceeds what's distributable.
  const takenCents = shareCents.filter((s) => s.gt(Rational.ZERO)).reduce((a, b) => a.add(b), Rational.ZERO);
  const over = takenCents.gt(Rational.of(distributable));

  const partners: PartnerAllocation[] = ordered.map((r, i) => {
    const share = rounded[i] as bigint;
    const reimbursement = reimbursements[r.partnerId] ?? 0n;
    return { partnerId: r.partnerId, ruleVersionId: r.ruleVersionId, formula: formulas[i] as string, share, reimbursement, total: share + reimbursement };
  });
  // Reimbursed partners without a rule this month still get their money back.
  for (const [partnerId, reimbursement] of Object.entries(reimbursements)) {
    if (!partners.some((p) => p.partnerId === partnerId)) {
      partners.push({ partnerId, ruleVersionId: "", formula: "", share: 0n, reimbursement, total: reimbursement });
    }
  }

  return {
    month,
    monthNumber: monthNumber(project.startMonth, month),
    net,
    profit,
    partnerPaid,
    reimbursed,
    lossOffset,
    distributable,
    available,
    partners,
    owner,
    over,
    state: { carriedLoss, carriedShortfall, owedReimbursements: owed, lifetimeProfit, ytdProfit, ytdYear: year },
  };
}

export function resolveRules(versions: readonly RuleVersion[], month: MonthKey): ResolvedRule[] {
  return rulesForMonth(versions, month).map((v) => ({ partnerId: v.partnerId, ruleVersionId: v.id, position: v.position, rule: v.rule }));
}

/** Runs months in ascending order, picking each month's rule versions and carrying state forward. */
export function runMonths(
  project: ProjectSettings,
  versions: readonly RuleVersion[],
  months: readonly { month: MonthKey; figures: MonthFigures }[],
  initial: CarriedState = INITIAL_STATE,
): MonthResult[] {
  const out: MonthResult[] = [];
  let state = initial;
  for (const { month, figures } of months) {
    const result = computeMonth(project, month, figures, resolveRules(versions, month), state);
    out.push(result);
    state = result.state;
  }
  return out;
}

/**
 * The scope a formula sees in a computed month, for the Split drawer's live
 * preview. `remaining` is what the month's other partners left: pass the
 * partner being edited so their own share is not subtracted.
 */
export function previewScope(project: ProjectSettings, result: MonthResult, figures: MonthFigures, excludePartnerId?: string): Scope {
  const units = (x: bigint) => minorToUnits(x, project.minorDigits);
  const taken = result.partners
    .filter((p) => p.partnerId !== excludePartnerId && p.share > 0n)
    .reduce((sum, p) => sum + p.share, 0n);
  const remaining = result.distributable - taken;
  const scope = new Map<string, Rational>([
    ["gross", units(figures.gross)],
    ["refunds", units(figures.refunds)],
    ["fees", units(figures.fees)],
    ["taxes", units(figures.taxes)],
    ["net", units(result.net)],
    ["expenses", units(figures.expenses)],
    ["shared", units(figures.shared)],
    ["profit", units(result.profit)],
    ["distributable", units(result.distributable)],
    ["remaining", units(remaining > 0n ? remaining : 0n)],
    ["mrr", units(figures.mrr)],
    ["month", Rational.of(result.monthNumber)],
    ["ytd_profit", units(result.state.ytdProfit)],
    ["lifetime_profit", units(result.state.lifetimeProfit)],
  ]);
  if (project.micro) {
    scope.set("received", units(figures.received ?? 0n));
    scope.set("contributions", units(figures.contributions ?? 0n));
    scope.set("available", units(result.available));
  }
  return scope;
}
