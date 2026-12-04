/**
 * Display formats from DESIGN.md §8. Money arrives as integer minor units
 * (`bigint`); it is turned into an exact decimal string and handed to Intl,
 * so no float is ever involved. Locale and timezone follow the workspace.
 */

export type Locale = "en-US" | "fr-FR";

const MINUS = "−"; // U+2212, never a hyphen
const NBSP = " ";

const fractionDigitsCache = new Map<string, number>();

/** Minor-unit digits for a currency (USD 2, JPY 0, KWD 3), from ICU. */
export function minorUnitDigits(currency: string): number {
  const cached = fractionDigitsCache.get(currency);
  if (cached !== undefined) return cached;
  const digits =
    new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  fractionDigitsCache.set(currency, digits);
  return digits;
}

/** `125000n` (USD) → `"1250.00"`; exact, sign kept. */
export function minorToDecimal(amount: bigint, currency: string): string {
  const digits = minorUnitDigits(currency);
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const s = abs.toString().padStart(digits + 1, "0");
  const whole = digits === 0 ? s : s.slice(0, -digits);
  const frac = digits === 0 ? "" : "." + s.slice(-digits);
  return (negative ? "-" : "") + whole + frac;
}

/** `"1250.00"` → `125000n`. Accepts a leading minus; rejects anything else. */
export function decimalToMinor(text: string, currency: string): bigint {
  const digits = minorUnitDigits(currency);
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!m) throw new Error(`Not a decimal amount: ${text}`);
  const [, sign, whole = "0", frac = ""] = m;
  if (frac.length > digits) throw new Error(`Too many decimals for ${currency}: ${text}`);
  const minor = BigInt(whole + frac.padEnd(digits, "0"));
  return sign ? -minor : minor;
}

type MoneyOptions = {
  /** Workspace base currency. A different currency gets its code appended: "€40.00 EUR". */
  base?: string;
};

/** `$1,260.00` · `−$12.00` · `€40.00 EUR` (other currency in tables) · fr-FR `1 260,00 €`. */
export function formatMoney(
  amount: bigint,
  currency: string,
  locale: Locale = "en-US",
  opts: MoneyOptions = {},
): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const nf = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" });
  let text = nf.format(minorToDecimal(abs, currency) as unknown as number);
  if (negative) text = MINUS + text;
  if (opts.base && opts.base !== currency) text += NBSP + currency;
  return text;
}

/** A limit in whole units, as DESIGN.md's threshold meter writes it: `€83,600` (cents shown only if there are any). */
export function formatMoneyWhole(amount: bigint, currency: string, locale: Locale = "en-US"): string {
  const digits = minorUnitDigits(currency);
  if (amount % 10n ** BigInt(digits) !== 0n) return formatMoney(amount, currency, locale);
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const nf = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const text = nf.format(minorToDecimal(abs, currency).split(".")[0] as unknown as number);
  return negative ? MINUS + text : text;
}

/** Axis labels: `$1.5K` · `$1.0K` · `$500` · `$0`. */
export function formatMoneyCompact(amount: bigint, currency: string, locale: Locale = "en-US"): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const decimal = minorToDecimal(abs, currency);
  const whole = BigInt(decimal.split(".")[0] ?? "0");
  const thousands = whole >= 1000n;
  const nf = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    notation: "compact",
    minimumFractionDigits: thousands ? 1 : 0,
    maximumFractionDigits: thousands ? 1 : 0,
  });
  const text = nf.format(decimal as unknown as number);
  return negative ? MINUS + text : text;
}

/** `50%` from a ratio given as a decimal string ("0.5") or number of percent (50). */
export function formatPercent(percent: number, locale: Locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(
    percent / 100,
  );
}

/** `2 partners` · `1 partner` · `3 unmapped`. Words come from the Copy deck. */
export function formatCount(n: number, singular: string, plural: string, locale: Locale = "en-US"): string {
  const word = new Intl.PluralRules(locale).select(n) === "one" ? singular : plural;
  return `${new Intl.NumberFormat(locale).format(n)} ${word}`;
}

type DateOptions = { locale?: Locale; timeZone: string; now?: Date };

function sameYear(a: Date, b: Date, timeZone: string): boolean {
  const y = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone });
  return y.format(a) === y.format(b);
}

/** `Oct 6` this year · `Oct 6, 2025` other years · fr-FR `6 oct.` */
export function formatDate(date: Date, { locale = "en-US", timeZone, now = new Date() }: DateOptions): string {
  const withYear = !sameYear(date, now, timeZone);
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone,
  }).format(date);
}

/** `Sep 30 – Oct 6` · `Sep 30, 2024 – Oct 6, 2025`. */
export function formatDateRange(
  start: Date,
  end: Date,
  { locale = "en-US", timeZone, now = new Date() }: DateOptions,
): string {
  const withYear = !sameYear(start, now, timeZone) || !sameYear(end, now, timeZone);
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone,
  })
    .formatRange(start, end)
    .replace(/ /g, " "); // ICU's thin spaces around the en dash → plain, as in the deck
}

/** `3:28 PM` · fr-FR `15:28`. */
export function formatTime(date: Date, { locale = "en-US", timeZone }: Omit<DateOptions, "now">): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(date);
}

/** Date field segments in the locale's order: en-US `09 / 30 / 2025`, fr-FR `30 / 09 / 2025`. */
export function formatDateField(date: Date, { locale = "en-US", timeZone }: Omit<DateOptions, "now">): string {
  return new Intl.DateTimeFormat(locale, { month: "2-digit", day: "2-digit", year: "numeric", timeZone })
    .formatToParts(date)
    .filter((p) => p.type !== "literal")
    .map((p) => p.value)
    .join(" / ");
}

export const EMPTY = "—"; // "—" for a value that isn't there yet
