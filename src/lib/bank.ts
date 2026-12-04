import { validDay, type Day } from "./calendar";
import { decimalToMinor } from "./format";

/**
 * Reading bank CSV exports into expenses (UF-24): amounts in either decimal
 * convention, dates in any of the usual orders, columns guessed from their
 * names and contents. Pure, so the import preview runs in the browser and the
 * server checks the same way before writing.
 */

/* --------------------------------- amounts -------------------------------- */

export type DecimalMark = "." | ",";

const MINUS = /^[-−–]/;

/** The decimal mark that reads the samples as amounts: "1 234,56" and "1.234,56" vote ",", "1,234.56" votes ".". */
export function detectDecimalMark(samples: readonly string[]): DecimalMark {
  let dot = 0;
  let comma = 0;
  for (const raw of samples) {
    const s = raw.replace(/[^\d.,]/g, "");
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    if (lastDot >= 0 && lastComma >= 0) {
      if (lastComma > lastDot) comma++;
      else dot++;
      continue;
    }
    const at = Math.max(lastDot, lastComma);
    if (at < 0) continue;
    const decimals = s.length - at - 1;
    if (decimals === 3) continue; // "1.234" or "1,234": a thousands group, undecided
    if (lastComma >= 0) comma++;
    else dot++;
  }
  return comma > dot ? "," : ".";
}

/**
 * "−1 234,56 €" → -123456n (two-digit currencies). Accepts a leading or
 * trailing minus, parentheses for negatives, currency symbols and codes,
 * spaces, NBSP and apostrophes as thousands separators. Null when it isn't an amount.
 */
export function parseAmount(text: string, mark: DecimalMark, currency = "EUR"): bigint | null {
  let s = text.trim();
  if (s === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/[A-Za-z€$£¥₹\s  ']/g, "");
  if (MINUS.test(s)) {
    negative = !negative;
    s = s.slice(1);
  } else if (/[-−–]$/.test(s)) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith("+")) s = s.slice(1);
  const thousands = mark === "," ? "." : ",";
  s = s.split(thousands).join("");
  if (mark === ",") s = s.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".") as [string, string?];
  const trimmed = frac.replace(/0+$/, "");
  try {
    const minor = decimalToMinor(trimmed ? `${whole}.${trimmed}` : whole, currency);
    return negative ? -minor : minor;
  } catch {
    return null; // more decimals than the currency has
  }
}

/**
 * An amount typed in a field: "49", "49.5", "49,50", "1 234,56", "1,234.56".
 * Only "1.234" or "1,234" is ambiguous; the workspace locale settles it.
 */
export function parseTypedAmount(text: string, locale: "en-US" | "fr-FR", currency: string): bigint | null {
  const s = text.trim();
  if (s === "") return null;
  const digits = s.replace(/[^\d.,]/g, "");
  const ambiguous = /^\d{1,3}[.,]\d{3}$/.test(digits);
  const mark: DecimalMark = ambiguous ? (locale === "fr-FR" ? "," : ".") : detectDecimalMark([s]);
  return parseAmount(s, mark, currency);
}

/* ---------------------------------- dates --------------------------------- */

export type DateOrder = "YMD" | "DMY" | "MDY";

function dateParts(text: string): [string, string, string] | null {
  const m = /^\s*(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T].*)?$/.exec(text);
  return m ? [m[1] as string, m[2] as string, m[3] as string] : null;
}

function year(y: string): number {
  return y.length <= 2 ? 2000 + Number(y) : Number(y);
}

export function parseDateAs(text: string, order: DateOrder): Day | null {
  const p = dateParts(text);
  if (!p) return null;
  const [a, b, c] = p;
  switch (order) {
    case "YMD":
      return a.length === 4 ? validDay(Number(a), Number(b), Number(c)) : null;
    case "DMY":
      return c.length === 4 || c.length === 2 ? validDay(year(c), Number(b), Number(a)) : null;
    case "MDY":
      return c.length === 4 || c.length === 2 ? validDay(year(c), Number(a), Number(b)) : null;
  }
}

/**
 * The order that reads every sample. Between DMY and MDY a day above 12
 * decides; failing that, comma decimals in the file mean a European bank
 * (DMY), and failing that, the workspace locale.
 */
export function detectDateOrder(samples: readonly string[], locale: "en-US" | "fr-FR", mark?: DecimalMark): DateOrder | null {
  const filled = samples.filter((s) => s.trim() !== "");
  if (filled.length === 0) return null;
  const fits = (["YMD", "DMY", "MDY"] as const).filter((o) => filled.every((s) => parseDateAs(s, o) !== null));
  if (fits.length === 0) return null;
  if (fits.length === 1) return fits[0] as DateOrder;
  if (fits.includes("YMD")) return "YMD";
  if (mark === ",") return "DMY";
  return locale === "fr-FR" ? "DMY" : "MDY";
}

/* --------------------------------- columns -------------------------------- */

export type ColumnMap = {
  date: number | null;
  /** One signed column (money out is negative), or a debit and a credit column. */
  amount: number | null;
  debit: number | null;
  credit: number | null;
  vendor: number | null;
  description: number | null;
};

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

const PATTERNS: Record<keyof ColumnMap, RegExp> = {
  date: /^(date|booking date|transaction date|posting date|posted|value date|date (de l'?)?operation|date comptable|date valeur|datum|jour)/,
  amount: /(amount|montant|betrag|somme|value|valeur)/,
  debit: /(debit|withdrawal|money out|paid out|sortie|depense)/,
  credit: /(credit|deposit|money in|paid in|entree|recette)/,
  vendor: /(payee|merchant|vendor|counterparty|beneficiaire|fournisseur|tiers|^name$|^nom$|commercant)/,
  description: /(description|libelle|label|memo|details|wording|reference|motif|intitule)/,
};

/** Columns by header name first, then by what the cells hold. */
export function guessColumns(header: readonly string[], rows: readonly (readonly string[])[], locale: "en-US" | "fr-FR"): ColumnMap {
  const names = header.map(fold);
  const find = (key: keyof ColumnMap, taken: Set<number>) => {
    const i = names.findIndex((n, idx) => !taken.has(idx) && PATTERNS[key].test(n));
    return i >= 0 ? i : null;
  };
  const taken = new Set<number>();
  const take = (i: number | null) => {
    if (i !== null) taken.add(i);
    return i;
  };
  const map: ColumnMap = { date: null, amount: null, debit: null, credit: null, vendor: null, description: null };
  map.date = take(find("date", taken));
  map.debit = take(find("debit", taken));
  map.credit = take(find("credit", taken));
  map.amount = map.debit === null ? take(find("amount", taken)) : null;
  map.vendor = take(find("vendor", taken));
  map.description = take(find("description", taken));

  const column = (i: number) => rows.map((r) => r[i] ?? "");
  if (map.date === null) {
    for (let i = 0; i < header.length; i++) {
      if (!taken.has(i) && detectDateOrder(column(i).slice(0, 20), locale)) {
        map.date = take(i);
        break;
      }
    }
  }
  if (map.amount === null && map.debit === null) {
    for (let i = 0; i < header.length; i++) {
      if (taken.has(i)) continue;
      const cells = column(i).slice(0, 20).filter((c) => c.trim() !== "");
      const mark = detectDecimalMark(cells);
      if (cells.length > 0 && cells.every((c) => parseAmount(c, mark) !== null) && cells.some((c) => /[.,]\d{2}\b/.test(c))) {
        map.amount = take(i);
        break;
      }
    }
  }
  if (map.vendor === null && map.description !== null) {
    map.vendor = map.description;
    map.description = null;
  }
  if (map.vendor === null) {
    for (let i = 0; i < header.length; i++) {
      if (!taken.has(i) && column(i).some((c) => /[a-z]{3,}/i.test(c))) {
        map.vendor = take(i);
        break;
      }
    }
  }
  return map;
}

/** True when the first row is a header: none of its cells reads as a date while the next row's do. */
export function hasHeader(rows: readonly (readonly string[])[], locale: "en-US" | "fr-FR"): boolean {
  const [first, second] = rows;
  if (!first) return false;
  if (!second) return first.every((c) => detectDateOrder([c], locale) === null && parseAmount(c, ".") === null);
  const firstHasDate = first.some((c) => detectDateOrder([c], locale) !== null);
  const secondHasDate = second.some((c) => detectDateOrder([c], locale) !== null);
  return !firstHasDate && secondHasDate;
}

/* ----------------------------------- rows ---------------------------------- */

export type BankRow = {
  index: number;
  date: Day | null;
  /** What was spent, positive. Money in is negative and left out by default. */
  amount: bigint | null;
  vendor: string;
  description: string;
  /** Money out: an expense. */
  outflow: boolean;
  /** Same date, amount and vendor seen earlier in the file: keeps identical rows apart. */
  occurrence: number;
};

export type ReadOptions = {
  map: ColumnMap;
  dateOrder: DateOrder | null;
  mark: DecimalMark;
  currency: string;
  /** One signed column where money out is positive (card statements): read it the other way round. */
  flip?: boolean;
};

export function readRows(rows: readonly (readonly string[])[], o: ReadOptions): BankRow[] {
  const seen = new Map<string, number>();
  return rows.map((r, index) => {
    const cell = (i: number | null) => (i === null ? "" : (r[i] ?? "").trim());
    const date = o.dateOrder ? parseDateAs(cell(o.map.date), o.dateOrder) : null;
    let signed: bigint | null = null;
    if (o.map.amount !== null) {
      signed = parseAmount(cell(o.map.amount), o.mark, o.currency);
    } else {
      const abs = (x: bigint) => (x < 0n ? -x : x);
      const debit = parseAmount(cell(o.map.debit), o.mark, o.currency);
      const credit = parseAmount(cell(o.map.credit), o.mark, o.currency);
      if (debit !== null && debit !== 0n) signed = -abs(debit);
      else if (credit !== null) signed = abs(credit);
    }
    const vendor = cleanVendor(cell(o.map.vendor) || cell(o.map.description));
    const description = o.map.vendor !== null && o.map.description !== null ? cell(o.map.description) : "";
    const amount = signed === null ? null : o.flip && o.map.amount !== null ? signed : -signed;
    const key = `${date}|${amount}|${vendor.toLowerCase()}`;
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return { index, date, amount, vendor, description, outflow: amount !== null && amount > 0n, occurrence };
  });
}

/** Collapses runs of spaces; bank prefixes stay, since rules match on "contains". */
export function cleanVendor(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/* ---------------------------------- rules --------------------------------- */

export type VendorRule = { match: string; projectId: string | null; shared: boolean; category: string | null };

/** The rule whose text the vendor contains; the longest match wins, so "apple developer" beats "apple". */
export function matchRule<R extends VendorRule>(vendor: string, rules: readonly R[]): R | null {
  const v = fold(vendor);
  let best: R | null = null;
  for (const r of rules) {
    const m = fold(r.match);
    if (m !== "" && v.includes(m) && (!best || m.length > fold(best.match).length)) best = r;
  }
  return best;
}

/** The text a rule saved from a vendor matches on: the vendor itself, folded. */
export function ruleMatchFor(vendor: string): string {
  return fold(cleanVendor(vendor));
}
