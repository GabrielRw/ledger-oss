import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * `t=<unix seconds>,v1=<hex>` signatures over `${t}.${rawBody}` with
 * HMAC-SHA256 — the scheme Stripe (`Stripe-Signature`) and RevenueCat
 * (`X-RevenueCat-Webhook-Signature`) both use. The body must be the raw
 * bytes as received; never re-serialise it.
 */

export type SignatureCheck = { ok: true; timestamp: number } | { ok: false; reason: string };

export function parseSignatureHeader(header: string | null): { timestamp: number; signatures: string[] } | null {
  if (!header) return null;
  let timestamp = -1;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && v) timestamp = Number(v);
    if (k === "v1" && v) signatures.push(v);
  }
  if (!Number.isFinite(timestamp) || timestamp < 0 || signatures.length === 0) return null;
  return { timestamp, signatures };
}

export function signPayload(timestamp: number, rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

export function verifySignature(
  rawBody: string,
  header: string | null,
  secret: string,
  { toleranceSeconds = 300, now = Date.now() }: { toleranceSeconds?: number; now?: number } = {},
): SignatureCheck {
  const parsed = parseSignatureHeader(header);
  if (!parsed) return { ok: false, reason: "No signature header." };
  const expected = Buffer.from(signPayload(parsed.timestamp, rawBody, secret), "hex");
  const matched = parsed.signatures.some((s) => {
    const given = Buffer.from(s, "hex");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!matched) return { ok: false, reason: "Signature mismatch." };
  if (toleranceSeconds > 0 && Math.abs(now / 1000 - parsed.timestamp) > toleranceSeconds) {
    return { ok: false, reason: "Signature too old." };
  }
  return { ok: true, timestamp: parsed.timestamp };
}

/** Builds the header value for a payload, for tests and the Stripe CLI-less local setup. */
export function buildSignatureHeader(rawBody: string, secret: string, timestamp = Math.floor(Date.now() / 1000)): string {
  return `t=${timestamp},v1=${signPayload(timestamp, rawBody, secret)}`;
}
