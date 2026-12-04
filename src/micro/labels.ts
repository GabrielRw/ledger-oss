import { copy, lazy, proposed } from "@/lib/copy";
import type { Locale } from "@/lib/format";
import { monthTitle } from "@/statements/month";
import { parsePeriodKey } from "./periods";
import type { Activity, RateKind } from "./rates";

/** UI words for activities and rate rows, all from the Copy deck (CFP, Services, Sales proposed). */

export const ACTIVITY_LABELS: Record<Activity, string> = lazy(() => ({
  services_bnc: copy.micro.servicesBnc,
  services_bic: copy.micro.servicesBic,
  sales_bic: copy.micro.salesBic,
}));

const KIND_LABELS: Record<RateKind, string> = lazy(() => ({
  contribution: copy.micro.contributions,
  versement_liberatoire: copy.micro.versementLiberatoire,
  cfp: proposed.cfp,
  acre: copy.micro.acre,
  revenue_cap: copy.micro.revenueCap,
  vat_threshold: copy.micro.vatThreshold,
}));

export function rateLabel(kind: RateKind, scope: string): string {
  const what = scope === "services" ? proposed.services : scope === "sales" ? proposed.sales : (ACTIVITY_LABELS[scope as Activity] ?? scope);
  return `${KIND_LABELS[kind]} · ${what}`;
}

export function isThreshold(kind: RateKind): boolean {
  return kind === "revenue_cap" || kind === "vat_threshold";
}

/** A declaration period: "September 2026" for a month, "Q3 2026" for a quarter. */
export function periodLabel(key: string, locale: Locale): string {
  const p = parsePeriodKey(key);
  if (!p) return key;
  return p.month ? monthTitle(key, locale) : `Q${p.quarter} ${p.y}`;
}
