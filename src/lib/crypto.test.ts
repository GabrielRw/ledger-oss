import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decrypt, encrypt } from "./crypto";

const key = randomBytes(32);

describe("AES-256-GCM at rest", () => {
  it("round-trips text, including empty and unicode", () => {
    for (const plain of ["", "sk_live_1234567890", "clé secrète · 秘密", "x".repeat(10_000)]) {
      expect(decrypt(encrypt(plain, key), key)).toBe(plain);
    }
  });

  it("never produces the same ciphertext twice (fresh IV every call)", () => {
    const a = encrypt("same", key);
    const b = encrypt("same", key);
    expect(a).not.toBe(b);
    expect(a).not.toContain("same");
  });

  it("fails with another key", () => {
    const sealed = encrypt("secret", key);
    expect(() => decrypt(sealed, randomBytes(32))).toThrow();
  });

  it("fails when tampered with", () => {
    const sealed = Buffer.from(encrypt("secret", key), "base64");
    sealed[sealed.length - 1] = (sealed[sealed.length - 1] ?? 0) ^ 0x01;
    expect(() => decrypt(sealed.toString("base64"), key)).toThrow();
    expect(() => decrypt("", key)).toThrow();
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => encrypt("x", randomBytes(16))).toThrow();
    expect(() => decrypt(encrypt("x", key), randomBytes(31))).toThrow();
  });
});
