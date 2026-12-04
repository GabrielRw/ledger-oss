import { env } from "@/lib/env";
import { formEncode, HttpError, requestJson } from "../http";
import type { StripeList } from "./types";

/** Pinned so object shapes don't drift under us; matches stripe-node 23.0.0. */
export const STRIPE_API_VERSION = "2026-09-30.endive";

export type StripeClientOptions = {
  /** Connect: act as this account with the platform key (Milestone 7). */
  stripeAccount?: string;
  apiBase?: string;
};

/** A key, or a function that hands out a fresh OAuth access token (they last an hour). */
export type Credential = string | (() => Promise<string>);

/**
 * Read-only client over fetch: a restricted key, or a Stripe App's OAuth
 * access token. Every call is a GET; the app never moves money.
 */
export class StripeClient {
  private readonly key: Credential;
  private readonly base: string;
  private readonly account: string | undefined;

  constructor(key: Credential, opts: StripeClientOptions = {}) {
    this.key = key;
    this.base = opts.apiBase ?? env.stripe.apiBase;
    this.account = opts.stripeAccount;
  }

  async get<T>(path: string, params: Record<string, unknown> = {}): Promise<T> {
    const query = formEncode(params);
    const url = `${this.base}/v1${path}${query ? `?${query}` : ""}`;
    const token = typeof this.key === "string" ? this.key : await this.key();
    return requestJson<T>(url, {
      headers: {
        authorization: `Bearer ${token}`,
        "stripe-version": STRIPE_API_VERSION,
        ...(this.account ? { "stripe-account": this.account } : {}),
      },
    });
  }

  /** Walks a list endpoint with `starting_after` until `has_more` is false. */
  async *list<T extends { id: string }>(path: string, params: Record<string, unknown> = {}): AsyncGenerator<T> {
    let startingAfter: string | undefined;
    for (;;) {
      const page = await this.get<StripeList<T>>(path, { limit: 100, ...params, starting_after: startingAfter });
      for (const item of page.data) yield item;
      const last = page.data[page.data.length - 1];
      if (!page.has_more || !last) return;
      startingAfter = last.id;
    }
  }
}

export function isPermissionError(e: unknown): boolean {
  if (!(e instanceof HttpError)) return false;
  const body = e.body as { error?: { type?: string; code?: string } } | null;
  return e.status === 403 || body?.error?.type === "invalid_request_error" && body.error.code === "permission_error";
}

export function isAuthError(e: unknown): boolean {
  return e instanceof HttpError && e.status === 401;
}
