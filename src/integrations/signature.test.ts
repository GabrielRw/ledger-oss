import { describe, expect, it } from "vitest";
import { buildSignatureHeader, parseSignatureHeader, signPayload, verifySignature } from "./signature";

/** `t=,v1=` HMAC-SHA256 signatures, as Stripe and RevenueCat send them. */

const secret = "whsec_test_secret";
const body = JSON.stringify({ id: "evt_1", type: "charge.succeeded", data: { object: { id: "ch_1" } } });
const now = 1_760_000_000_000;
const t = Math.floor(now / 1000);

describe("verifySignature", () => {
  it("accepts a header built for the same body, secret and time", () => {
    const header = buildSignatureHeader(body, secret, t);
    expect(verifySignature(body, header, secret, { now })).toEqual({ ok: true, timestamp: t });
  });

  it("rejects a different body, a different secret and a tampered signature", () => {
    const header = buildSignatureHeader(body, secret, t);
    expect(verifySignature(body + " ", header, secret, { now }).ok).toBe(false);
    expect(verifySignature(body, header, "whsec_other", { now }).ok).toBe(false);
    const flipped = header.slice(0, -1) + (header.endsWith("0") ? "1" : "0");
    expect(verifySignature(body, flipped, secret, { now }).ok).toBe(false);
    expect(verifySignature(body, `t=${t},v1=abc`, secret, { now })).toEqual({ ok: false, reason: "Signature mismatch." });
  });

  it("rejects a signature outside the tolerance window, in both directions", () => {
    const header = buildSignatureHeader(body, secret, t);
    expect(verifySignature(body, header, secret, { now: now + 301_000 })).toEqual({ ok: false, reason: "Signature too old." });
    expect(verifySignature(body, header, secret, { now: now - 301_000 }).ok).toBe(false);
    expect(verifySignature(body, header, secret, { now: now + 299_000 }).ok).toBe(true);
    expect(verifySignature(body, header, secret, { now: now + 3_600_000, toleranceSeconds: 0 }).ok).toBe(true); // disabled
  });

  it("accepts any one of several v1 signatures (secret rotation)", () => {
    const header = `t=${t},v1=${signPayload(t, body, "whsec_old")},v1=${signPayload(t, body, secret)}`;
    expect(verifySignature(body, header, secret, { now }).ok).toBe(true);
    expect(verifySignature(body, header, "whsec_old", { now }).ok).toBe(true);
    expect(verifySignature(body, header, "whsec_new", { now }).ok).toBe(false);
  });

  it("rejects a missing or malformed header without throwing", () => {
    expect(verifySignature(body, null, secret, { now })).toEqual({ ok: false, reason: "No signature header." });
    expect(verifySignature(body, "", secret, { now }).ok).toBe(false);
    expect(verifySignature(body, "v1=deadbeef", secret, { now }).ok).toBe(false); // no timestamp
    expect(verifySignature(body, `t=${t}`, secret, { now }).ok).toBe(false); // no signature
    expect(verifySignature(body, "t=soon,v1=00", secret, { now }).ok).toBe(false);
    expect(verifySignature(body, `t=${t},v1=zz`, secret, { now }).ok).toBe(false); // not hex
  });

  it("the body is signed as raw bytes, so a re-serialised body fails", () => {
    const header = buildSignatureHeader(body, secret, t);
    const reserialised = JSON.stringify(JSON.parse(body), null, 2);
    expect(verifySignature(reserialised, header, secret, { now }).ok).toBe(false);
  });
});

describe("parseSignatureHeader", () => {
  it("reads the timestamp and every v1 part, ignoring unknown schemes and spaces", () => {
    expect(parseSignatureHeader(`t=${t}, v1=aa, v0=bb ,v1=cc`)).toEqual({ timestamp: t, signatures: ["aa", "cc"] });
  });
});
