import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { env } from "@/lib/env";
import { requestJson } from "../http";

/**
 * Daily FX rates (ECB reference rates through Frankfurter), cached in
 * `fx_rate`. A weekend or holiday resolves to the last business day, which
 * is what the ECB publishes. Conversion is exact rational arithmetic on the
 * published rate, rounded once to the target currency's minor unit.
 */

export { convertMinor, dateKey } from "./convert";

export type FxRate = { rate: string; rateDate: string };

type FrankfurterDay = { amount: number; base: string; date: string; rates: Record<string, number> };

export async function getRate(date: string, base: string, quote: string): Promise<FxRate> {
  if (base === quote) return { rate: "1", rateDate: date };
  const [cached] = await db
    .select()
    .from(schema.fxRate)
    .where(and(eq(schema.fxRate.date, date), eq(schema.fxRate.base, base), eq(schema.fxRate.quote, quote)))
    .limit(1);
  if (cached) return { rate: cached.rate, rateDate: cached.rateDate };

  const data = await requestJson<FrankfurterDay>(`${env.fx.apiBase}/${date}?base=${base}&symbols=${quote}`);
  const raw = data.rates?.[quote];
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(`No ${base}→${quote} rate for ${date}.`);
  }
  const rate = raw.toString();
  await db
    .insert(schema.fxRate)
    .values({ date, base, quote, rate, rateDate: data.date })
    .onConflictDoNothing();
  return { rate, rateDate: data.date };
}
