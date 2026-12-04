import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { isLive } from "@/integrations/live";
import { db, schema } from "@/db";
import { eventId } from "@/integrations/revenuecat/map";
import { ingestRevenueCatEvent } from "@/integrations/revenuecat/sync";
import type { RCWebhookBody } from "@/integrations/revenuecat/types";
import { verifySignature } from "@/integrations/signature";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * POST /api/webhooks/revenuecat/[connectionId] — one URL per connection.
 * Verified by the Authorization header the connection generated (and the
 * HMAC signature when a signing secret is stored). Unknown ids are rejected.
 */
export async function POST(request: Request, context: { params: Promise<{ connectionId: string }> }) {
  const { connectionId } = await context.params;
  if (!/^[0-9a-f-]{36}$/.test(connectionId)) return NextResponse.json({ error: "unknown_connection" }, { status: 404 });
  const [conn] = await db.select().from(schema.connection).where(eq(schema.connection.id, connectionId)).limit(1);
  if (!conn || conn.provider !== "revenuecat" || !isLive(conn)) return NextResponse.json({ error: "unknown_connection" }, { status: 404 });

  const raw = await request.text();
  const expectedAuth = conn.webhookAuthEnc ? decrypt(conn.webhookAuthEnc, env.encryptionKey) : null;
  const givenAuth = request.headers.get("authorization") ?? "";
  if (!expectedAuth || !safeEqual(givenAuth, expectedAuth)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (conn.webhookSecretEnc) {
    const check = verifySignature(raw, request.headers.get("x-revenuecat-webhook-signature"), decrypt(conn.webhookSecretEnc, env.encryptionKey));
    if (!check.ok) return NextResponse.json({ error: "signature" }, { status: 400 });
  }

  let body: RCWebhookBody;
  try {
    body = JSON.parse(raw) as RCWebhookBody;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const event = body?.event;
  if (!event?.id || !event.type) return NextResponse.json({ error: "invalid_event" }, { status: 400 });

  const [logged] = await db
    .insert(schema.webhookEvent)
    .values({ connectionId: conn.id, provider: "revenuecat", externalId: eventId(event.id), type: event.type, payload: body as unknown as Record<string, unknown> })
    .onConflictDoNothing()
    .returning({ id: schema.webhookEvent.id });
  if (!logged) return NextResponse.json({ received: true, duplicate: true });

  try {
    const result = await ingestRevenueCatEvent(conn, event);
    const outcome = result.inserted + result.updated > 0 ? "processed" : `ignored:${Object.keys(result.skippedReasons).join(",") || "no_money"}`;
    await db.update(schema.webhookEvent).set({ processedAt: new Date(), outcome }).where(eq(schema.webhookEvent.id, logged.id));
    await db.update(schema.connection).set({ lastSyncedAt: new Date(), status: conn.status === "error" ? "connected" : conn.status }).where(eq(schema.connection.id, conn.id));
    return NextResponse.json({ received: true, outcome });
  } catch (e) {
    await db
      .update(schema.webhookEvent)
      .set({ processedAt: new Date(), outcome: "error", error: e instanceof Error ? e.message.slice(0, 500) : String(e) })
      .where(eq(schema.webhookEvent.id, logged.id));
    return NextResponse.json({ error: "processing" }, { status: 500 });
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
