import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import type { Connection } from "@/db/schema";
import { liveConnection } from "@/integrations/live";
import { stripeDeauthorized } from "@/integrations/oauth/connect";
import { verifySignature } from "@/integrations/signature";
import { syncStripeSubscription } from "@/integrations/stripe/sync";
import type { StripeEvent, StripeSubscription } from "@/integrations/stripe/types";
import { planStripeEvent } from "@/integrations/stripe/webhooks";
import { enqueue, QUEUES } from "@/jobs/queue";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * POST /api/webhooks/stripe — every Stripe connection shares this endpoint.
 * The signature is checked against each connection's own secret, then the
 * CLI/platform secret from the environment. Events whose account we don't
 * know are rejected. The event is logged, then the money is refetched by a job.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  const header = request.headers.get("stripe-signature");

  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!event?.id || !event.type) return NextResponse.json({ error: "invalid_event" }, { status: 400 });

  const candidates = await db
    .select()
    .from(schema.connection)
    .where(and(eq(schema.connection.provider, "stripe"), liveConnection()));
  // Connect events name their account; direct-account events don't, so try every connection's secret.
  const byAccount = event.account ? candidates.filter((c) => c.externalAccountId === event.account) : candidates;

  let conn: Connection | null = null;
  for (const c of byAccount) {
    const secrets = [c.webhookSecretEnc ? decrypt(c.webhookSecretEnc, env.encryptionKey) : null, env.stripe.webhookSecret || null].filter(
      (s): s is string => Boolean(s),
    );
    if (secrets.some((s) => verifySignature(raw, header, s).ok)) {
      conn = c;
      break;
    }
  }
  if (!conn) return NextResponse.json({ error: "signature" }, { status: 400 });
  if (!event.livemode && !env.stripe.allowTestMode) return NextResponse.json({ received: true, ignored: "test_mode" });
  // The Stripe App was uninstalled from the account: the connection expires, its history stays.
  if (event.type === "account.application.deauthorized") {
    await stripeDeauthorized(conn.externalAccountId);
    return NextResponse.json({ received: true, outcome: "deauthorized" });
  }

  const [logged] = await db
    .insert(schema.webhookEvent)
    .values({ connectionId: conn.id, provider: "stripe", externalId: event.id, type: event.type, payload: event as unknown as Record<string, unknown> })
    .onConflictDoNothing()
    .returning({ id: schema.webhookEvent.id });
  if (!logged) return NextResponse.json({ received: true, duplicate: true });

  const plan = planStripeEvent(event);
  let outcome = "ignored";
  try {
    if (plan.kind === "sync_object") {
      await enqueue(QUEUES.stripeSync, { connectionId: conn.id, objectId: plan.objectId }, { singletonKey: `stripe:${conn.id}:${plan.objectId}` });
      outcome = "queued";
    } else if (plan.kind === "sync_invoice") {
      await enqueue(QUEUES.stripeSync, { connectionId: conn.id, invoiceId: plan.invoiceId }, { singletonKey: `stripe:${conn.id}:${plan.invoiceId}` });
      outcome = "queued";
    } else if (plan.kind === "sync_subscription") {
      await syncStripeSubscription(conn, event.data.object as unknown as StripeSubscription);
      outcome = "processed";
    }
    await db.update(schema.webhookEvent).set({ processedAt: new Date(), outcome }).where(eq(schema.webhookEvent.id, logged.id));
  } catch (e) {
    await db
      .update(schema.webhookEvent)
      .set({ processedAt: new Date(), outcome: "error", error: e instanceof Error ? e.message.slice(0, 500) : String(e) })
      .where(eq(schema.webhookEvent.id, logged.id));
    return NextResponse.json({ error: "processing" }, { status: 500 });
  }
  return NextResponse.json({ received: true, outcome });
}
