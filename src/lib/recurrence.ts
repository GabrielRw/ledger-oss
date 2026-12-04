import { addMonths, type Day } from "./calendar";

/**
 * Recurring expenses (UF-23). Monthly ones post every month on the start
 * date's day (clamped: Jan 31 → Feb 28 → Mar 31). Yearly ones post once a
 * year, or a twelfth every month when amortized: the Apple Developer Program,
 * $99.00 a year, becomes $8.25 a month. A yearly amount that doesn't split
 * evenly gives its leftover cents to the first months of each year.
 */

export type Cadence = "monthly" | "yearly";

export type RecurringSpec = {
  cadence: Cadence;
  amortize: boolean;
  /** Per posting for monthly; per year for yearly. Minor units. */
  amount: bigint;
  startDate: Day;
  endDate: Day | null;
  /** Postings already made. */
  posted: number;
};

export type Posting = { n: number; date: Day; amount: bigint };

export function stepMonths(spec: Pick<RecurringSpec, "cadence" | "amortize">): number {
  return spec.cadence === "monthly" || spec.amortize ? 1 : 12;
}

/** The n-th posting's date (0-based), always counted from the start so month ends don't drift. */
export function occurrenceDate(spec: Pick<RecurringSpec, "cadence" | "amortize" | "startDate">, n: number): Day {
  return addMonths(spec.startDate, stepMonths(spec) * n);
}

export function occurrenceAmount(spec: Pick<RecurringSpec, "cadence" | "amortize" | "amount">, n: number): bigint {
  if (!(spec.cadence === "yearly" && spec.amortize)) return spec.amount;
  const negative = spec.amount < 0n;
  const abs = negative ? -spec.amount : spec.amount;
  const base = abs / 12n;
  const leftover = abs - base * 12n;
  const part = base + (BigInt(n % 12) < leftover ? 1n : 0n);
  return negative ? -part : part;
}

/** Postings due on or before `today`, from the first not yet posted. At most `limit`, oldest first. */
export function duePostings(spec: RecurringSpec, today: Day, limit = 120): Posting[] {
  const out: Posting[] = [];
  for (let n = spec.posted; out.length < limit; n++) {
    const date = occurrenceDate(spec, n);
    if (date > today) break;
    if (spec.endDate !== null && date > spec.endDate) break;
    out.push({ n, date, amount: occurrenceAmount(spec, n) });
  }
  return out;
}

/** The date of the next posting, or null when the end date has passed. */
export function nextPostingDate(spec: RecurringSpec): Day | null {
  const date = occurrenceDate(spec, spec.posted);
  return spec.endDate !== null && date > spec.endDate ? null : date;
}
