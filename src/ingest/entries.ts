import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection, NewEntry, NewSubscription, Source, Workspace } from "@/db/schema";
import { convertMinor, dateKey, getRate } from "@/integrations/fx";
import { monthOf } from "@/engine";
import { countsAtOf } from "@/lib/basis";
import { env } from "@/lib/env";
import { loadLocks } from "@/split/locks";
import { monthStart } from "@/split/months";
import { dropsDuplicate, type DedupeInput } from "./dedupe";
import { monthlyRecurring, MRR_STATUSES, type EntryDraft, type SourceKey, type SubscriptionDraft } from "./types";
import { backdateProjectStarts, resolveProjectId, sourcesForConnection, upsertSources } from "./sources";

export type IngestContext = {
  workspace: Workspace;
  connection: Connection;
};

export type IngestResult = { inserted: number; updated: number; skipped: number; skippedReasons: Record<string, number> };

const keyOf = (k: SourceKey) => `${k.kind}:${k.externalId}`;

/** `coalesce(existing, value)` without binding a typeless null. */
function keepOrSet(column: typeof schema.entry.projectId | typeof schema.subscription.projectId, value: string | null) {
  return value ? sql`coalesce(${column}, ${value}::uuid)` : sql`${column}`;
}

/**
 * PRJ-6: when the same Stripe account is connected, RevenueCat's copies of
 * Stripe and Web Billing sales are dropped, unless the project says otherwise.
 * The decision itself is `dropsDuplicate`; this gathers its inputs.
 */
export async function shouldDropForDedupe(
  ctx: IngestContext,
  draft: EntryDraft,
  source: Source | null,
  projectId: string | null,
): Promise<boolean> {
  if (ctx.connection.provider !== "revenuecat" || !(draft.store === "STRIPE" || draft.store === "RC_BILLING")) return false;
  let stripeSalesFrom: DedupeInput["stripeSalesFrom"] = null;
  if (projectId) {
    const [p] = await db.select({ from: schema.project.stripeSalesFrom }).from(schema.project).where(eq(schema.project.id, projectId)).limit(1);
    stripeSalesFrom = p?.from ?? null;
  }
  const stripeConnections = await db
    .select({ account: schema.connection.externalAccountId })
    .from(schema.connection)
    .where(and(eq(schema.connection.workspaceId, ctx.workspace.id), eq(schema.connection.provider, "stripe")));
  return dropsDuplicate({
    provider: ctx.connection.provider,
    store: draft.store,
    stripeSalesFrom,
    stripeAccounts: stripeConnections.map((c) => c.account),
    linkedStripeAccount: (source?.details as { stripe_account_id?: string } | null)?.stripe_account_id ?? null,
  });
}

/** Inserts new entries, refreshes known ones. Idempotent on (connection, external id). */
export async function ingestEntries(ctx: IngestContext, drafts: readonly EntryDraft[]): Promise<IngestResult> {
  const result: IngestResult = { inserted: 0, updated: 0, skipped: 0, skippedReasons: {} };
  const skip = (reason: string) => {
    result.skipped++;
    result.skippedReasons[reason] = (result.skippedReasons[reason] ?? 0) + 1;
  };

  const keys = drafts.flatMap((d) => (d.source ? [d.source] : []));
  const sourceMap = await upsertSources(ctx.connection, keys);
  const all = await sourcesForConnection(ctx.connection.id);
  const base = ctx.workspace.baseCurrency;

  const existing = new Map<string, { id: string; projectId: string | null; countsAt: Date | null }>();
  const ids = drafts.map((d) => d.externalId);
  if (ids.length > 0) {
    const rows = await db
      .select({
        id: schema.entry.id,
        externalId: schema.entry.externalId,
        projectId: schema.entry.projectId,
        occurredAt: schema.entry.occurredAt,
        receivedAt: schema.entry.receivedAt,
        countsAt: schema.entry.countsAt,
        store: schema.entry.store,
      })
      .from(schema.entry)
      .where(and(eq(schema.entry.connectionId, ctx.connection.id), inArray(schema.entry.externalId, ids)));
    for (const r of rows) existing.set(r.externalId, { id: r.id, projectId: r.projectId, countsAt: countsAtOf(ctx.workspace, r) });
  }
  // Closed months never change (UF-27): a known entry there stays as it closed; a new one counts in the next open month.
  const locks = await loadLocks(ctx.workspace.id);
  const tz = ctx.workspace.timezone;

  for (const draft of drafts) {
    if (!draft.livemode && !env.stripe.allowTestMode) {
      skip("test_mode");
      continue;
    }
    if (draft.environment === "SANDBOX") {
      skip("sandbox");
      continue;
    }
    const source = draft.source ? (sourceMap.get(keyOf(draft.source)) ?? null) : null;
    const resolvedProject = resolveProjectId(source, all);
    if (await shouldDropForDedupe(ctx, draft, source, resolvedProject)) {
      skip("dedupe");
      continue;
    }

    const prior = existing.get(draft.externalId);
    if (prior?.countsAt && locks.isClosed(monthOf(prior.countsAt, tz))) {
      skip("closed_month");
      continue;
    }
    // A store sale in micro mode counts when the store pays it (Mark received), never before.
    const counted = countsAtOf(ctx.workspace, { store: draft.store ?? null, occurredAt: draft.occurredAt, receivedAt: draft.receivedAt ?? null, countsAt: null });
    const adjustment =
      !prior && counted && locks.isClosed(monthOf(counted, tz))
        ? { countsAt: monthStart(locks.openFrom(monthOf(counted, tz)), ctx.workspace), adjustedFrom: monthOf(counted, tz) }
        : null;

    const amounts = await fillFromOriginal(ctx.connection.id, draft);
    const day = dateKey(draft.occurredAt, ctx.workspace.timezone);
    const fx = amounts.currency === base ? null : await getRate(day, amounts.currency, base);
    const conv = (x: bigint) => (fx ? convertMinor(x, amounts.currency, base, fx.rate) : x);

    const values: NewEntry = {
      workspaceId: ctx.workspace.id,
      connectionId: ctx.connection.id,
      sourceId: source?.id ?? null,
      projectId: prior?.projectId ?? resolvedProject,
      externalId: draft.externalId,
      relatedExternalId: draft.relatedExternalId ?? null,
      type: draft.type,
      status: draft.status,
      occurredAt: draft.occurredAt,
      receivedAt: draft.receivedAt ?? null,
      currency: amounts.currency,
      gross: amounts.gross,
      fee: amounts.fee,
      tax: amounts.tax,
      net: amounts.net,
      fxRate: fx?.rate ?? null,
      grossBase: conv(amounts.gross),
      feeBase: conv(amounts.fee),
      taxBase: conv(amounts.tax),
      // Derived, not converted on its own: gross − fees − taxes holds to the cent in the base currency too.
      netBase: conv(amounts.gross) - conv(amounts.fee) - conv(amounts.tax),
      originalCurrency: draft.originalCurrency ?? null,
      originalGross: draft.originalGross ?? null,
      description: draft.description ?? null,
      customer: draft.customer ?? null,
      productId: draft.productId ?? null,
      store: draft.store ?? null,
      environment: draft.environment ?? null,
      periodStart: draft.periodStart ?? null,
      periodEnd: draft.periodEnd ?? null,
      countsAt: adjustment?.countsAt ?? null,
      adjustedFrom: adjustment?.adjustedFrom ?? null,
      raw: draft.raw,
    };

    await db
      .insert(schema.entry)
      .values(values)
      .onConflictDoUpdate({
        target: [schema.entry.connectionId, schema.entry.externalId],
        set: {
          sourceId: values.sourceId,
          // A project set by hand stays; an inherited one follows the source.
          projectId: keepOrSet(schema.entry.projectId, values.projectId ?? null),
          relatedExternalId: values.relatedExternalId,
          type: values.type,
          status: values.status,
          occurredAt: values.occurredAt,
          // A store payment marked received keeps its day; a provider's own date replaces it.
          receivedAt: values.receivedAt ?? sql`${schema.entry.receivedAt}`,
          currency: values.currency,
          gross: values.gross,
          fee: values.fee,
          tax: values.tax,
          net: values.net,
          fxRate: values.fxRate,
          grossBase: values.grossBase,
          feeBase: values.feeBase,
          taxBase: values.taxBase,
          netBase: values.netBase,
          originalCurrency: values.originalCurrency,
          originalGross: values.originalGross,
          description: values.description,
          customer: values.customer,
          productId: values.productId,
          store: values.store,
          environment: values.environment,
          periodStart: values.periodStart,
          periodEnd: values.periodEnd,
          raw: values.raw,
          updatedAt: new Date(),
        },
      });
    if (prior) result.updated++;
    else result.inserted++;
  }

  // Refunds and disputes change the status of the sale they belong to.
  const related = new Set(drafts.filter((d) => (d.type === "refund" || d.type === "dispute" || d.type === "dispute_won") && d.relatedExternalId).map((d) => d.relatedExternalId as string));
  for (const chargeId of related) await refreshRelatedStatus(ctx.connection.id, chargeId);
  // History can arrive after a project was suggested: it starts no later than its first entry.
  if (result.inserted > 0) await backdateProjectStarts(ctx.workspace.id);

  return result;
}

type Amounts = { currency: string; gross: bigint; fee: bigint; tax: bigint; net: bigint };

/** A refund or reversal that arrived without an amount takes the sale's amounts, negated or restored. */
async function fillFromOriginal(connectionId: string, draft: EntryDraft): Promise<Amounts> {
  const own: Amounts = { currency: draft.currency, gross: draft.gross, fee: draft.fee, tax: draft.tax, net: draft.net };
  if (draft.gross !== 0n || !draft.relatedExternalId || !(draft.type === "refund" || draft.type === "adjustment")) return own;
  const [sale] = await db
    .select({ currency: schema.entry.currency, gross: schema.entry.gross, fee: schema.entry.fee, tax: schema.entry.tax, net: schema.entry.net })
    .from(schema.entry)
    .where(
      and(
        eq(schema.entry.connectionId, connectionId),
        eq(schema.entry.relatedExternalId, draft.relatedExternalId),
        inArray(schema.entry.type, ["sale", "renewal"]),
      ),
    )
    .limit(1);
  if (!sale) return own;
  const sign = draft.type === "refund" ? -1n : 1n;
  return { currency: sale.currency, gross: sign * sale.gross, fee: sign * sale.fee, tax: sign * sale.tax, net: sign * sale.net };
}

/**
 * Status of the sale behind `relatedExternalId`: refunded when refunds cover
 * it, disputed while a dispute is open, succeeded otherwise.
 */
export async function refreshRelatedStatus(connectionId: string, relatedExternalId: string): Promise<void> {
  const rows = await db
    .select({ id: schema.entry.id, type: schema.entry.type, gross: schema.entry.gross, status: schema.entry.status })
    .from(schema.entry)
    .where(and(eq(schema.entry.connectionId, connectionId), eq(schema.entry.relatedExternalId, relatedExternalId)));
  const sale = rows.find((r) => r.type === "sale" || r.type === "renewal");
  if (!sale) return;
  const refunded = rows.filter((r) => r.type === "refund").reduce((s, r) => s - r.gross, 0n);
  const disputes = rows.filter((r) => r.type === "dispute").length;
  const won = rows.filter((r) => r.type === "dispute_won").length;
  let status: (typeof schema.entryStatus.enumValues)[number] = "succeeded";
  if (disputes > won) status = "disputed";
  else if (sale.gross > 0n && refunded >= sale.gross) status = "refunded";
  if (status !== sale.status) {
    await db.update(schema.entry).set({ status, updatedAt: new Date() }).where(eq(schema.entry.id, sale.id));
  }
}

/** Provider subscriptions → `subscription` rows, idempotent. */
export async function ingestSubscriptions(ctx: IngestContext, drafts: readonly SubscriptionDraft[]): Promise<number> {
  const keys = drafts.flatMap((d) => (d.source ? [d.source] : []));
  const sourceMap = await upsertSources(ctx.connection, keys);
  const all = await sourcesForConnection(ctx.connection.id);
  let n = 0;
  for (const d of drafts) {
    if (!d.livemode && !env.stripe.allowTestMode) continue;
    const source = d.source ? (sourceMap.get(keyOf(d.source)) ?? null) : null;
    const active = MRR_STATUSES.includes(d.status);
    const values: NewSubscription = {
      workspaceId: ctx.workspace.id,
      connectionId: ctx.connection.id,
      sourceId: source?.id ?? null,
      projectId: resolveProjectId(source, all),
      externalId: d.externalId,
      status: d.status,
      currency: d.currency,
      amount: d.amount,
      interval: d.interval,
      intervalCount: d.intervalCount,
      mrr: active ? monthlyRecurring(d.amount, d.interval, d.intervalCount) : 0n,
      customer: d.customer ?? null,
      productId: d.productId ?? null,
      currentPeriodEnd: d.currentPeriodEnd ?? null,
      canceledAt: d.canceledAt ?? null,
      startedAt: d.startedAt ?? null,
      trialEnd: d.trialEnd ?? null,
      endedAt: d.endedAt ?? null,
      raw: d.raw,
    };
    await db
      .insert(schema.subscription)
      .values(values)
      .onConflictDoUpdate({
        target: [schema.subscription.connectionId, schema.subscription.externalId],
        set: { ...values, projectId: keepOrSet(schema.subscription.projectId, values.projectId ?? null), updatedAt: new Date() },
      });
    n++;
  }
  return n;
}
