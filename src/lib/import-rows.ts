import { isoDay, parseIsoDay, type Day } from "./calendar";

/**
 * The rows the import preview sends to the server (UF-24), checked before
 * anything is written. Pure, so the browser and the tests share it.
 */

export const MAX_IMPORT_ROWS = 2000;

/** Where a row goes: "" Unassigned, "shared", or a project id. */
export type ImportTarget = "" | "shared" | string;

export type ImportRow = {
  date: Day;
  /** Minor units of the import currency; positive = spent, negative = money back. */
  amount: bigint;
  vendor: string;
  description: string;
  /** Same date, amount and vendor seen earlier in the file. */
  occurrence: number;
  target: ImportTarget;
  category: string | null;
  /** Save "vendor → target, category" as a rule. */
  always: boolean;
};

/** What travels as JSON: the amount as a string, the date as an ISO day. */
export type ImportRowWire = Omit<ImportRow, "date" | "amount" | "category"> & { date: string; amount: string; category: string };

export function toWire(r: ImportRow): ImportRowWire {
  return { ...r, date: isoDay(r.date), amount: r.amount.toString(), category: r.category ?? "" };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Null when anything is off: the server refuses the whole batch rather than half of it. */
export function parseImportRows(json: string): ImportRow[] | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (!Array.isArray(data) || data.length === 0 || data.length > MAX_IMPORT_ROWS) return null;
  const out: ImportRow[] = [];
  for (const item of data) {
    if (typeof item !== "object" || item === null) return null;
    const r = item as Record<string, unknown>;
    const date = typeof r.date === "string" ? parseIsoDay(r.date) : null;
    if (date === null) return null;
    if (typeof r.amount !== "string" || !/^-?\d{1,15}$/.test(r.amount)) return null;
    const amount = BigInt(r.amount);
    if (amount === 0n) return null;
    if (typeof r.vendor !== "string" || r.vendor.trim() === "" || r.vendor.length > 200) return null;
    if (typeof r.description !== "string" || r.description.length > 500) return null;
    if (typeof r.occurrence !== "number" || !Number.isInteger(r.occurrence) || r.occurrence < 0 || r.occurrence > MAX_IMPORT_ROWS) return null;
    if (typeof r.target !== "string" || !(r.target === "" || r.target === "shared" || UUID.test(r.target))) return null;
    if (typeof r.category !== "string" || r.category.length > 100) return null;
    if (typeof r.always !== "boolean") return null;
    out.push({
      date,
      amount,
      vendor: r.vendor.trim(),
      description: r.description.trim(),
      occurrence: r.occurrence,
      target: r.target,
      category: r.category.trim() || null,
      always: r.always,
    });
  }
  return out;
}

/** The text a row's fingerprint is made of: importing the same file twice adds nothing. */
export function fingerprintText(r: Pick<ImportRow, "date" | "amount" | "vendor" | "description" | "occurrence">, currency: string): string {
  return [isoDay(r.date), r.amount.toString(), currency, r.vendor.toLowerCase(), r.description.toLowerCase(), String(r.occurrence)].join("|");
}
