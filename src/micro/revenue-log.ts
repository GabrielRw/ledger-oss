import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { effectiveAt, receivedAmount, receivedBasis } from "@/lib/basis";
import { addDays, day, parseIsoDay, startOfDay, type Day } from "@/lib/calendar";
import { names } from "@/lib/copy";
import { PAID_LATER } from "./apple";

/**
 * The revenue log (livre des recettes, UF-43): one line per receipt in a
 * calendar year, by the day the money was received. A store payment is one
 * receipt (its sales and any gap together); every other sale or refund is
 * its own line. Fees are costs, not receipts, and are left out.
 */

export type Receipt = {
  on: Day;
  payer: string | null;
  amount: bigint;
  /** How it was paid: the provider or store that collected it. */
  method: string;
  reference: string;
  project: string | null;
};

const storeName = (s: string | null) => (s ? (names.stores[s] ?? s) : names.stripe);

export async function revenueLog(counted: Workspace, year: number): Promise<Receipt[]> {
  const workspace = receivedBasis(counted);
  const tz = workspace.timezone;
  const from = startOfDay(day(year, 1, 1), tz);
  const to = startOfDay(addDays(day(year, 12, 31), 1), tz);
  const at = effectiveAt(workspace);
  const received = receivedAmount(workspace);
  const inYear = and(
    eq(schema.entry.workspaceId, workspace.id),
    sql`${at} >= ${from.toISOString()}::timestamptz`,
    sql`${at} < ${to.toISOString()}::timestamptz`,
  );
  const later = inArray(schema.entry.store, [...PAID_LATER]);

  const [payments, single] = await Promise.all([
    db
      .select({
        on: schema.storePayment.receivedOn,
        store: schema.storePayment.store,
        period: schema.storePayment.period,
        amount: sql<string>`coalesce(sum(${received}), 0)`,
        projects: sql<string[]>`array_remove(array_agg(distinct ${schema.project.name}), null)`,
      })
      .from(schema.entry)
      .innerJoin(schema.storePayment, eq(schema.entry.paymentId, schema.storePayment.id))
      .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
      .where(and(inYear, later, isNotNull(schema.entry.paymentId)))
      .groupBy(schema.storePayment.id, schema.storePayment.receivedOn, schema.storePayment.store, schema.storePayment.period),
    db
      .select({
        on: sql<string>`to_char((${at} at time zone ${tz})::date, 'YYYY-MM-DD')`,
        store: schema.entry.store,
        customer: schema.entry.customer,
        description: schema.entry.description,
        externalId: schema.entry.externalId,
        relatedExternalId: schema.entry.relatedExternalId,
        amount: sql<string>`${received}`,
        project: schema.project.name,
        type: schema.entry.type,
      })
      .from(schema.entry)
      .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
      // Store sales without a payment here were pinned to a month before micro mode: each its own line.
      .where(and(inYear, sql`not (${later} and ${schema.entry.paymentId} is not null)`, sql`${schema.entry.type} <> 'fee'`)),
  ]);

  const out: Receipt[] = [];
  for (const p of payments) {
    const on = parseIsoDay(p.on);
    if (on === null) continue;
    const amount = BigInt(p.amount);
    if (amount === 0n) continue;
    out.push({ on, payer: storeName(p.store), amount, method: storeName(p.store), reference: `${storeName(p.store)} · ${p.period}`, project: p.projects.join(", ") || null });
  }
  for (const e of single) {
    const on = parseIsoDay(e.on);
    const amount = BigInt(e.amount);
    if (on === null || amount === 0n) continue;
    out.push({
      on,
      payer: e.customer ?? e.description,
      amount,
      method: storeName(e.store),
      reference: e.type === "refund" || e.type === "dispute" || e.type === "dispute_won" ? e.externalId : (e.relatedExternalId ?? e.externalId),
      project: e.project,
    });
  }
  return out.sort((a, b) => a.on - b.on || a.reference.localeCompare(b.reference));
}

/** Years with a receipt, newest first, and always this one. */
export async function revenueLogYears(counted: Workspace, thisYear: number): Promise<number[]> {
  const workspace = receivedBasis(counted);
  const at = effectiveAt(workspace);
  const [row] = await db
    .select({ first: sql<string | null>`to_char((min(${at}) at time zone ${workspace.timezone}), 'YYYY')` })
    .from(schema.entry)
    .where(eq(schema.entry.workspaceId, workspace.id));
  const first = row?.first ? Math.min(Number(row.first), thisYear) : thisYear;
  const years: number[] = [];
  for (let y = thisYear; y >= first; y--) years.push(y);
  return years;
}
