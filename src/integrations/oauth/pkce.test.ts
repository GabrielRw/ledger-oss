import { describe, expect, it } from "vitest";
import { codeChallenge, hashState, randomToken } from "./pkce";

describe("PKCE and state", () => {
  it("derives the S256 challenge of RFC 7636's example", () => {
    expect(codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("makes URL-safe random tokens of the size asked, never twice the same", () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 bytes, base64url, no padding
    expect(a).not.toBe(b);
    expect(randomToken(48)).toMatch(/^[A-Za-z0-9_-]{64}$/); // a verifier: 43 to 128 characters
  });

  it("stores states hashed", () => {
    expect(hashState("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
