import type { entryStatus, entryType, sourceKind } from "@/db/schema";

export type EntryType = (typeof entryType.enumValues)[number];
export type EntryStatus = (typeof entryStatus.enumValues)[number];
export type SourceKind = (typeof sourceKind.enumValues)[number];

/** The most specific provider object a money event belongs to, for mapping to a project. */
export type SourceKey = { kind: SourceKind; externalId: string; name?: string; details?: Record<string, unknown> };

/**
 * A money event as a provider mapper produces it, before the ingest layer
 * maps it to a project and converts it to the base currency. Amounts are
 * minor units of `currency`; `net = gross − fee − tax`.
 */
export type EntryDraft = {
  externalId: string;
  relatedExternalId?: string | null;
  source?: SourceKey | null;
  type: EntryType;
  status: EntryStatus;
  occurredAt: Date;
  receivedAt?: Date | null;
  currency: string;
  gross: bigint;
  fee: bigint;
  tax: bigint;
  net: bigint;
  originalCurrency?: string | null;
  originalGross?: bigint | null;
  description?: string | null;
  customer?: string | null;
  productId?: string | null;
  store?: string | null;
  environment?: string | null;
  /** The service period a subscription sale pays for, when the provider says. */
  periodStart?: Date | null;
  periodEnd?: Date | null;
  livemode: boolean;
  raw: Record<string, unknown>;
};

/** A provider's subscription, for MRR. */
export type SubscriptionDraft = {
  externalId: string;
  source?: SourceKey | null;
  status: string;
  currency: string;
  amount: bigint;
  interval: string;
  intervalCount: number;
  customer?: string | null;
  productId?: string | null;
  currentPeriodEnd?: Date | null;
  canceledAt?: Date | null;
  /** Billing start, trial end (no MRR before it) and end (no MRR after it). */
  startedAt?: Date | null;
  trialEnd?: Date | null;
  endedAt?: Date | null;
  livemode: boolean;
  raw: Record<string, unknown>;
};

/** Subscription states that count toward MRR now. Trials don't: nothing has been paid for them yet. */
export const MRR_STATUSES: readonly string[] = ["active", "past_due"];

/** Monthly recurring revenue for an interval amount: yearly ÷ 12, weekly × 52 ÷ 12, daily × 365 ÷ 12. Rounded to the unit. */
export function monthlyRecurring(amount: bigint, interval: string, intervalCount: number): bigint {
  const count = BigInt(Math.max(1, intervalCount));
  const scaled = amount * 1000n; // three extra digits to round once
  let perMonth: bigint;
  switch (interval) {
    case "year":
      perMonth = scaled / (12n * count);
      break;
    case "month":
      perMonth = scaled / count;
      break;
    case "week":
      perMonth = (scaled * 52n) / (12n * count);
      break;
    case "day":
      perMonth = (scaled * 365n) / (12n * count);
      break;
    default:
      perMonth = scaled / count;
  }
  return (perMonth + 500n) / 1000n;
}
