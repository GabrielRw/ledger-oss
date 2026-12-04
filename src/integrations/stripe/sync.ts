import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection } from "@/db/schema";
import { ingestEntries, ingestSubscriptions, type IngestContext, type IngestResult } from "@/ingest/entries";
import { upsertSources } from "@/ingest/sources";
import type { EntryDraft, SubscriptionDraft } from "@/ingest/types";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { grantAccessToken } from "../oauth/grants";
import { StripeClient } from "./client";
import { balanceTransactionToEntry, invoiceFacts, subscriptionToDraft, type InvoiceFacts, type StripeMapContext } from "./map";
import type {
  StripeList,
  StripeBalanceTransaction,
  StripeDispute,
  StripeInvoice,
  StripeInvoicePayment,
  StripeProduct,
  StripeRefund,
  StripeSubscription,
} from "./types";

export type Progress = { step: string; done: number; total: number | null };

export function stripeClientFor(conn: Connection): StripeClient {
  const grantId = conn.grantId;
  if (conn.auth === "oauth" && grantId) return new StripeClient(() => grantAccessToken(grantId));
  return new StripeClient(decrypt(conn.tokenEnc, env.encryptionKey));
}

async function loadContext(conn: Connection): Promise<IngestContext> {
  const [workspace] = await db.select().from(schema.workspace).where(eq(schema.workspace.id, conn.workspaceId)).limit(1);
  if (!workspace) throw new Error("Workspace not found.");
  return { workspace, connection: conn };
}

/** Products → names and sources, so entries can be mapped by product. */
async function loadProducts(client: StripeClient, conn: Connection): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const keys = [];
  for await (const p of client.list<StripeProduct>("/products", { limit: 100 })) {
    names.set(p.id, p.name);
    keys.push({ kind: "stripe_product" as const, externalId: p.id, name: p.name });
  }
  await upsertSources(conn, [{ kind: "stripe_account", externalId: conn.externalAccountId, name: conn.label }, ...keys]);
  return names;
}

/** Invoice facts by PaymentIntent, from invoice payments with their invoices expanded. */
async function loadInvoices(client: StripeClient, since: number): Promise<Map<string, InvoiceFacts>> {
  const byPaymentIntent = new Map<string, InvoiceFacts>();
  for await (const ip of client.list<StripeInvoicePayment>("/invoice_payments", {
    limit: 100,
    created: { gte: since },
    expand: ["data.invoice"],
  })) {
    collectInvoiceFacts(ip, byPaymentIntent);
  }
  return byPaymentIntent;
}

/** The same facts for a handful of PaymentIntents, one filtered call each (webhooks). */
async function loadInvoicesFor(client: StripeClient, paymentIntents: Iterable<string>): Promise<Map<string, InvoiceFacts>> {
  const byPaymentIntent = new Map<string, InvoiceFacts>();
  for (const pi of new Set(paymentIntents)) {
    for await (const ip of client.list<StripeInvoicePayment>("/invoice_payments", {
      limit: 10,
      payment: { type: "payment_intent", payment_intent: pi },
      expand: ["data.invoice"],
    })) {
      collectInvoiceFacts(ip, byPaymentIntent);
    }
  }
  return byPaymentIntent;
}

function collectInvoiceFacts(ip: StripeInvoicePayment, into: Map<string, InvoiceFacts>): void {
  const pi = ip.payment?.payment_intent;
  const inv = ip.invoice as unknown;
  if (!pi || !inv || typeof inv !== "object") return;
  into.set(pi, invoiceFacts(inv as StripeInvoice));
}

function paymentIntentsOf(txns: readonly StripeBalanceTransaction[]): string[] {
  const out: string[] = [];
  for (const t of txns) {
    const src = t.source;
    if (src && typeof src === "object" && src.object === "charge" && typeof (src as { payment_intent?: unknown }).payment_intent === "string") {
      out.push((src as { payment_intent: string }).payment_intent);
    }
  }
  return out;
}

function mapContext(conn: Connection, productNames: Map<string, string>, invoices: Map<string, InvoiceFacts>): StripeMapContext {
  return { accountId: conn.externalAccountId, accountName: conn.label, productNames, invoicesByPaymentIntent: invoices };
}

/** Where a Stripe backfill is: balance transactions page by page (newest first), then subscriptions. */
export type StripeCursor = { phase: "transactions" | "subscriptions"; since: number; after?: string; done: number };

export type BackfillOptions<C> = {
  months?: number;
  /** Resume here (a run a time limit cut short). */
  cursor?: C | null;
  /** Stop between pages after this instant (ms) and hand back the cursor. Null: run to the end. */
  deadline?: number | null;
  onProgress?: (p: Progress, cursor: C) => Promise<void> | void;
};

export type BackfillSlice<C> = { done: boolean; cursor: C; result: IngestResult };

function addResult(total: IngestResult, r: IngestResult): void {
  total.inserted += r.inserted;
  total.updated += r.updated;
  total.skipped += r.skipped;
  for (const [k, v] of Object.entries(r.skippedReasons)) total.skippedReasons[k] = (total.skippedReasons[k] ?? 0) + v;
}

/**
 * UF-06: `balance_transactions` for the last `months`, newest first, a page
 * at a time; then subscriptions for MRR. Progress counts transactions and
 * the month reached, so the Sources page shows months filling in. Every page
 * moves the cursor, so a run stopped by a time limit picks up where it was.
 */
export async function backfillStripe(conn: Connection, opts: BackfillOptions<StripeCursor> = {}): Promise<BackfillSlice<StripeCursor>> {
  const client = stripeClientFor(conn);
  const ctx = await loadContext(conn);
  const cursor: StripeCursor = opts.cursor ?? { phase: "transactions", since: Math.floor(Date.now() / 1000) - (opts.months ?? 12) * 31 * 24 * 3600, done: 0 };
  const progress = async (p: Progress) => opts.onProgress?.(p, cursor);
  const total: IngestResult = { inserted: 0, updated: 0, skipped: 0, skippedReasons: {} };

  await progress({ step: "products", done: cursor.done, total: null });
  const productNames = await loadProducts(client, conn);
  if (cursor.phase === "transactions") {
    await progress({ step: "invoices", done: cursor.done, total: null });
    const mctx = mapContext(conn, productNames, await loadInvoices(client, cursor.since));
    for (;;) {
      const page = await client.get<StripeList<StripeBalanceTransaction>>("/balance_transactions", {
        limit: 100,
        created: { gte: cursor.since },
        expand: ["data.source"],
        starting_after: cursor.after,
      });
      const drafts = page.data.map((t) => balanceTransactionToEntry(t, mctx)).filter((d): d is EntryDraft => d !== null);
      if (drafts.length > 0) addResult(total, await ingestEntries(ctx, drafts));
      const last = page.data[page.data.length - 1];
      cursor.done += page.data.length;
      if (last) cursor.after = last.id;
      await progress({ step: last ? new Date(last.created * 1000).toISOString().slice(0, 7) : "transactions", done: cursor.done, total: null });
      if (!page.has_more || !last) break;
      // Out of time: the next slice starts from this page's last transaction. Every slice moves at least a page.
      if (opts.deadline && Date.now() > opts.deadline) return { done: false, cursor, result: total };
    }
    cursor.phase = "subscriptions";
    delete cursor.after;
  }

  await progress({ step: "subscriptions", done: cursor.done, total: null });
  const mctx = mapContext(conn, productNames, new Map());
  const subs: SubscriptionDraft[] = [];
  for await (const sub of client.list<StripeSubscription>("/subscriptions", { limit: 100, status: "all" })) {
    const d = subscriptionToDraft(sub, mctx);
    if (d) subs.push(d);
  }
  await ingestSubscriptions(ctx, subs);
  return { done: true, cursor, result: total };
}

/** CON-7: anything created since the last sync, with two days of overlap, plus subscriptions. */
export async function reconcileStripe(conn: Connection): Promise<IngestResult> {
  const overlapDays = 2;
  const from = conn.lastSyncedAt ? conn.lastSyncedAt.getTime() / 1000 - overlapDays * 86400 : Date.now() / 1000 - 31 * 86400;
  const client = stripeClientFor(conn);
  const ctx = await loadContext(conn);
  const productNames = await loadProducts(client, conn);
  const invoices = await loadInvoices(client, Math.floor(from));
  const mctx = mapContext(conn, productNames, invoices);
  const drafts: EntryDraft[] = [];
  for await (const txn of client.list<StripeBalanceTransaction>("/balance_transactions", {
    limit: 100,
    created: { gte: Math.floor(from) },
    expand: ["data.source"],
  })) {
    const d = balanceTransactionToEntry(txn, mctx);
    if (d) drafts.push(d);
  }
  const result = await ingestEntries(ctx, drafts);
  const subs: SubscriptionDraft[] = [];
  for await (const sub of client.list<StripeSubscription>("/subscriptions", { limit: 100, status: "all" })) {
    const d = subscriptionToDraft(sub, mctx);
    if (d) subs.push(d);
  }
  await ingestSubscriptions(ctx, subs);
  return result;
}

/**
 * Webhooks name a charge, refund or dispute; the balance transactions behind
 * that object are the source of truth, so fetch and ingest those.
 */
export async function syncStripeObject(conn: Connection, objectId: string): Promise<IngestResult> {
  const client = stripeClientFor(conn);
  const ctx = await loadContext(conn);
  const txns: StripeBalanceTransaction[] = [];
  for await (const txn of client.list<StripeBalanceTransaction>("/balance_transactions", {
    limit: 100,
    source: objectId,
    expand: ["data.source"],
  })) {
    txns.push(txn);
  }
  if (objectId.startsWith("ch_") || objectId.startsWith("py_")) {
    // Refunds and disputes have balance transactions of their own, keyed by the refund or dispute.
    const ids = new Set<string>();
    for await (const refund of client.list<StripeRefund>("/refunds", { limit: 100, charge: objectId })) {
      if (refund.balance_transaction) ids.add(refund.balance_transaction);
    }
    for await (const dispute of client.list<StripeDispute>("/disputes", { limit: 100, charge: objectId })) {
      for (const bt of (dispute as unknown as { balance_transactions?: { id: string }[] }).balance_transactions ?? []) ids.add(bt.id);
    }
    for (const id of ids) {
      txns.push(await client.get<StripeBalanceTransaction>(`/balance_transactions/${id}`, { expand: ["source"] }));
    }
  }
  const [productNames, invoices] = await Promise.all([loadProducts(client, conn), loadInvoicesFor(client, paymentIntentsOf(txns))]);
  const mctx = mapContext(conn, productNames, invoices);
  const drafts = txns.map((t) => balanceTransactionToEntry(t, mctx)).filter((d): d is EntryDraft => d !== null);
  return ingestEntries(ctx, drafts);
}

/** invoice.paid: find the charges that paid the invoice and refetch them, so renewals and tax land. */
export async function syncStripeInvoice(conn: Connection, invoiceId: string): Promise<void> {
  const client = stripeClientFor(conn);
  const paymentIntents: string[] = [];
  for await (const ip of client.list<StripeInvoicePayment>("/invoice_payments", { limit: 10, invoice: invoiceId })) {
    if (ip.payment?.payment_intent) paymentIntents.push(ip.payment.payment_intent);
  }
  for (const pi of paymentIntents) {
    for await (const charge of client.list<{ id: string }>("/charges", { limit: 10, payment_intent: pi })) {
      await syncStripeObject(conn, charge.id);
    }
  }
}

/** customer.subscription.* webhooks carry the subscription itself. */
export async function syncStripeSubscription(conn: Connection, sub: StripeSubscription): Promise<void> {
  const ctx = await loadContext(conn);
  const d = subscriptionToDraft(sub, { accountId: conn.externalAccountId, accountName: conn.label });
  if (d) await ingestSubscriptions(ctx, [d]);
}
