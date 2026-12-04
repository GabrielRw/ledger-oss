import { env } from "@/lib/env";
import { HttpError, requestJson } from "../http";
import type { RCList } from "./types";

/**
 * RevenueCat REST API v2 over fetch, with a per-domain throttle under the
 * documented rate limits (Customer Information 480/min, Project
 * Configuration 60/min, Charts & Metrics 25/min).
 */

type Domain = "customer" | "project" | "charts";

const MIN_GAP_MS: Record<Domain, number> = { customer: 135, project: 1050, charts: 2500 };

function domainOf(path: string): Domain {
  if (/\/(charts|metrics)\b/.test(path)) return "charts";
  if (/\/(customers|subscriptions|purchases)\b/.test(path)) return "customer";
  return "project";
}

/** An API v2 key, or a function that hands out a fresh OAuth access token (atk_, one hour). */
export type Credential = string | (() => Promise<string>);

export class RevenueCatClient {
  private readonly key: Credential;
  private readonly base: string;
  private readonly nextAllowed: Record<Domain, number> = { customer: 0, project: 0, charts: 0 };

  constructor(key: Credential, apiBase?: string) {
    this.key = key;
    this.base = apiBase ?? env.revenuecat.apiBase;
  }

  private async bearer(): Promise<string> {
    return `Bearer ${typeof this.key === "string" ? this.key : await this.key()}`;
  }

  private async throttle(domain: Domain): Promise<void> {
    const now = Date.now();
    const wait = this.nextAllowed[domain] - now;
    this.nextAllowed[domain] = Math.max(now, this.nextAllowed[domain]) + MIN_GAP_MS[domain];
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }

  private url(path: string, params: Record<string, string | number | undefined> = {}): string {
    const u = new URL(path.startsWith("http") ? path : `${this.base}${path.startsWith("/v2/") ? path.slice(3) : path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
    return u.toString();
  }

  async get<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    await this.throttle(domainOf(path));
    return requestJson<T>(this.url(path, params), { headers: { authorization: await this.bearer() } });
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    await this.throttle(domainOf(path));
    return requestJson<T>(this.url(path), {
      method: "POST",
      headers: { authorization: await this.bearer(), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  async delete(path: string): Promise<void> {
    await this.throttle(domainOf(path));
    await requestJson<unknown>(this.url(path), { method: "DELETE", headers: { authorization: await this.bearer() } });
  }

  /** Follows `next_page` until it is absent. */
  async *list<T>(path: string, params: Record<string, string | number | undefined> = {}): AsyncGenerator<T> {
    let next: string | null = this.url(path, { limit: 100, ...params });
    while (next) {
      const page: RCList<T> = await this.get<RCList<T>>(next);
      for (const item of page.items) yield item;
      next = page.next_page ? this.url(page.next_page) : null;
    }
  }
}

export function isForbidden(e: unknown): boolean {
  return e instanceof HttpError && e.status === 403;
}

export function isUnauthorized(e: unknown): boolean {
  return e instanceof HttpError && e.status === 401;
}
