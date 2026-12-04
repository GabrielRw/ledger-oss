/**
 * One fetch for every provider: JSON in, JSON out, a short timeout, and a
 * retry with backoff on 429 and 5xx (Retry-After honoured). Nothing here logs
 * a URL or a header, so keys never reach the logs.
 */

export class HttpError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly url: string;

  constructor(status: number, body: unknown, url: string) {
    super(`HTTP ${status} from ${redact(url)}`);
    this.name = "HttpError";
    this.status = status;
    this.body = body;
    this.url = url;
  }
}

function redact(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return "request";
  }
}

export type RequestOptions = {
  method?: "GET" | "POST" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  retries?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function requestJson<T>(url: string, opts: RequestOptions = {}): Promise<T> {
  const retries = opts.retries ?? 3;
  let attempt = 0;
  for (;;) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30_000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { accept: "application/json", ...opts.headers },
        body: opts.body,
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < retries) {
        attempt++;
        await sleep(300 * 2 ** attempt);
        continue;
      }
      throw e;
    }
    clearTimeout(timer);

    const text = await res.text();
    const body: unknown = text ? safeJson(text) : null;
    if (res.ok) return body as T;

    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < retries) {
      attempt++;
      const after = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : 300 * 2 ** attempt);
      continue;
    }
    throw new HttpError(res.status, body, url);
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** application/x-www-form-urlencoded with Stripe's bracket syntax for nested params and arrays. */
export function formEncode(params: Record<string, unknown>, prefix = ""): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      for (const v of value) parts.push(`${encodeURIComponent(`${name}[]`)}=${encodeURIComponent(String(v))}`);
    } else if (typeof value === "object") {
      parts.push(formEncode(value as Record<string, unknown>, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.filter(Boolean).join("&");
}
