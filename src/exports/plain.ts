/** JSON for the export (PLT-5): exact money, files as text, nothing secret. */

/** A row as JSON can hold it: bigints as strings, bytes as base64, the named columns left out. */
export function plain(row: Record<string, unknown>, omit: readonly string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (omit.includes(k)) continue;
    out[k] = typeof v === "bigint" ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v;
  }
  return out;
}

/** JSON.stringify that writes bigints as strings, wherever they are. */
export function json(value: unknown): string {
  return JSON.stringify(value, (_k, x: unknown) => (typeof x === "bigint" ? x.toString() : x));
}
