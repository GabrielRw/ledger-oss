import type { MonthKey } from "@/engine";
import type { Locale } from "@/lib/format";

/** "September 2026" · fr-FR "septembre 2026". */
export function monthTitle(month: MonthKey, locale: Locale): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** "Sep 2026" for tables. */
export function monthShort(month: MonthKey, locale: Locale): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 15)));
}
