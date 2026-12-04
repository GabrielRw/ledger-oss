import { createHash, randomBytes } from "node:crypto";

/** OAuth's random parts (RFC 6749 state, RFC 7636 PKCE), pure. */

/** A random, URL-safe token: `bytes` of entropy. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** S256: base64url(SHA-256(verifier)), no padding. */
export function codeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** States are stored hashed, so the table alone can't finish a sign-in. */
export function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}
