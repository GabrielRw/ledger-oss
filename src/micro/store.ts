import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { Rational } from "@/engine";
import { audit } from "@/lib/audit";
import { pinForBasis } from "@/lib/basis-switch";
import { addDays, dayIn, isoDay, parseIsoDay, startOfDay, type Day } from "@/lib/calendar";
import { effectiveAt, receivedAmount, receivedBasis } from "@/lib/basis";
import { contributionsOf, groupOf, MICRO_DEFAULTS, roundCents, tidy, totalRate, type Activity, type MicroOptions, type RateKind, type RateRow } from "./rates";

/**
 * Micro-entreprise mode, stored (UF-39, UF-44): the workspace's switches, its
 * rates and thresholds with valid-from days, and the received revenue they
 * apply to. Rates are rows the owner confirms each January, never constants.
 */

export class MicroError extends Error {}

export type Micro = { rows: RateRow[]; options: MicroOptions; defaultActivity: Activity };

export function isMicro(workspace: Pick<Workspace, "regime">): boolean {
  return workspace.regime === "micro_fr";
}

export async function loadMicro(workspace: Workspace): Promise<Micro> {
  const rows = await db
    .select({ kind: schema.taxRate.kind, scope: schema.taxRate.scope, value: schema.taxRate.value, validFrom: schema.taxRate.validFrom })
    .from(schema.taxRate)
    .where(eq(schema.taxRate.workspaceId, workspace.id));
  return {
    rows,
    options: { versementLiberatoire: workspace.versementLiberatoire, acreUntil: workspace.acreUntil },
    defaultActivity: workspace.activity,
  };
}

export type MicroSettings = {
  on: boolean;
  activity: Activity;
  declareEvery: "month" | "quarter";
  versementLiberatoire: boolean;
  acreUntil: Day | null;
  storeAmount: "proceeds" | "price";
  /** PLT-6: what a company counts by; micro mode counts its splits and cards by sale date. */
  basis: "earned" | "cash";
};

/** UF-39: Status, Activity, Declaration, Versement libératoire, ACRE. Micro mode counts splits and cards by sale date and declares by received date (receivedBasis); a company counts by its Basis (PLT-6). */
export async function saveMicroSettings(workspace: Workspace, actorUserId: string | null, s: MicroSettings, now = new Date()): Promise<void> {
  if (s.on && workspace.baseCurrency !== "EUR") throw new MicroError("currency");
  const today = dayIn(now, workspace.timezone);
  const revenueBasis = s.on ? "earned" : s.basis;
  await db.transaction(async (tx) => {
    // Closed months never change: what they counted stays counted there, under the new basis too.
    await pinForBasis(tx, workspace, workspace, { revenueBasis, stripeReceived: workspace.stripeReceived });
    await tx
      .update(schema.workspace)
      .set({
        regime: s.on ? "micro_fr" : "company",
        revenueBasis,
        activity: s.activity,
        declareEvery: s.declareEvery,
        versementLiberatoire: s.versementLiberatoire,
        acreUntil: s.acreUntil === null ? null : isoDay(s.acreUntil),
        storeAmount: s.storeAmount,
        microSince: workspace.microSince ?? (s.on ? isoDay(today) : null),
        updatedAt: new Date(),
      })
      .where(eq(schema.workspace.id, workspace.id));
  });
  if (s.on) await seedRates(workspace, actorUserId, now);
  await audit(workspace.id, actorUserId, "micro.settings", `workspace:${workspace.id}`, {
    before: { regime: workspace.regime, revenueBasis: workspace.revenueBasis, activity: workspace.activity, declareEvery: workspace.declareEvery, versementLiberatoire: workspace.versementLiberatoire, acreUntil: workspace.acreUntil },
    after: { regime: s.on ? "micro_fr" : "company", revenueBasis, activity: s.activity, declareEvery: s.declareEvery, versementLiberatoire: s.versementLiberatoire, acreUntil: s.acreUntil === null ? null : isoDay(s.acreUntil) },
  });
}

/** The first time: SPEC's defaults, valid from January 1 of this year, waiting for the owner's Confirm. */
export async function seedRates(workspace: Workspace, actorUserId: string | null, now = new Date()): Promise<void> {
  const [any] = await db.select({ id: schema.taxRate.id }).from(schema.taxRate).where(eq(schema.taxRate.workspaceId, workspace.id)).limit(1);
  if (any) return;
  const year = Number(isoDay(dayIn(now, workspace.timezone)).slice(0, 4));
  // The defaults are for their year; from a later year on they wait for January's Confirm (UF-44).
  const validFrom = `${Math.min(year, MICRO_DEFAULTS.year)}-01-01`;
  await db
    .insert(schema.taxRate)
    .values(MICRO_DEFAULTS.rows.map((r) => ({ workspaceId: workspace.id, kind: r.kind, scope: r.scope, value: r.value, validFrom, createdBy: actorUserId })))
    .onConflictDoNothing();
}

const RATE = /^\d{1,2}(\.\d{1,3})?$/;

const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

/**
 * UF-44 (and the first Confirm of UF-39): every rate and threshold as the
 * owner checked it on urssaf.fr, valid from January 1 of this year unless a
 * later day is given (a rate that changes on July 1).
 */
export async function confirmRates(workspace: Workspace, actorUserId: string | null, values: Record<string, string>, now = new Date(), from: Day | null = null): Promise<void> {
  const year = Number(isoDay(dayIn(now, workspace.timezone)).slice(0, 4));
  const validFrom = from === null ? `${year}-01-01` : isoDay(from);
  if (Number(validFrom.slice(0, 4)) !== year) throw new MicroError("validFrom");
  const current = await loadMicro(workspace);
  const rows: { kind: RateKind; scope: string; value: string }[] = [];
  for (const r of MICRO_DEFAULTS.rows) {
    const key = `${r.kind}:${r.scope}`;
    const typed = (values[key] ?? "").trim().replace(",", ".");
    const fallback = current.rows.filter((x) => x.kind === r.kind && x.scope === r.scope && x.validFrom <= validFrom).sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0]?.value ?? r.value;
    const value = typed === "" ? fallback : typed;
    const threshold = r.kind === "revenue_cap" || r.kind === "vat_threshold";
    if (!(threshold ? AMOUNT : RATE).test(value)) throw new MicroError(key);
    rows.push({ kind: r.kind, scope: r.scope, value: tidy(Rational.parse(value).toFixed(threshold ? 2 : 3)) });
  }
  await db.transaction(async (tx) => {
    for (const r of rows) {
      await tx
        .insert(schema.taxRate)
        .values({ workspaceId: workspace.id, ...r, validFrom, createdBy: actorUserId })
        .onConflictDoUpdate({ target: [schema.taxRate.workspaceId, schema.taxRate.kind, schema.taxRate.scope, schema.taxRate.validFrom], set: { value: r.value, createdBy: actorUserId, createdAt: new Date() } });
    }
    await tx.update(schema.workspace).set({ ratesConfirmedYear: year, updatedAt: new Date() }).where(eq(schema.workspace.id, workspace.id));
  });
  await audit(workspace.id, actorUserId, "micro.rates_confirm", `workspace:${workspace.id}`, { after: { validFrom, rates: Object.fromEntries(rows.map((r) => [`${r.kind}:${r.scope}`, r.value])) } });
}

/** Received revenue per day and activity, for Home and the declarations. Unmapped entries take the workspace activity. */
export async function receivedByDay(counted: Workspace, from: Day, to: Day, projectId: string | null = null): Promise<Map<Day, Map<Activity, bigint>>> {
  const workspace = receivedBasis(counted);
  const at = effectiveAt(workspace);
  const rows = await db
    .select({
      day: sql<string>`to_char((${at} at time zone ${workspace.timezone})::date, 'YYYY-MM-DD')`,
      activity: sql<Activity>`coalesce(${schema.project.activity}, ${workspace.activity})`,
      received: sql<string>`coalesce(sum(${receivedAmount(workspace)}), 0)`,
    })
    .from(schema.entry)
    .leftJoin(schema.project, eq(schema.entry.projectId, schema.project.id))
    .where(
      and(
        eq(schema.entry.workspaceId, workspace.id),
        projectId ? eq(schema.entry.projectId, projectId) : undefined,
        sql`${at} >= ${startOfDay(from, workspace.timezone).toISOString()}::timestamptz`,
        sql`${at} < ${startOfDay(addDays(to, 1), workspace.timezone).toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sql`1`, sql`2`);
  const out = new Map<Day, Map<Activity, bigint>>();
  for (const r of rows) {
    const d = parseIsoDay(r.day);
    if (d === null) continue;
    const m = out.get(d) ?? new Map<Activity, bigint>();
    m.set(r.activity, (m.get(r.activity) ?? 0n) + BigInt(r.received));
    out.set(d, m);
  }
  return out;
}

/** Received and contributions over days, per activity, each activity rounded once (UF-41). */
export function sumContributions(micro: Micro, byDay: ReadonlyMap<Day, ReadonlyMap<Activity, bigint>>, from: Day, to: Day): Map<Activity, { received: bigint; contributions: bigint }> {
  const exact = new Map<Activity, { received: bigint; contributions: Rational }>();
  for (const [d, acts] of byDay) {
    if (d < from || d > to) continue;
    for (const [activity, received] of acts) {
      const rate = totalRate(micro.rows, activity, isoDay(d), micro.options);
      const v = exact.get(activity) ?? { received: 0n, contributions: Rational.ZERO };
      v.received += received;
      v.contributions = v.contributions.add(contributionsOf(Rational.of(received), rate));
      exact.set(activity, v);
    }
  }
  return new Map([...exact].map(([a, v]) => [a, { received: v.received, contributions: roundCents(v.contributions) }]));
}

/** Year-to-date received, services and sales apart, for the caps (UF-42). */
export function ytdByGroup(byDay: ReadonlyMap<Day, ReadonlyMap<Activity, bigint>>): { services: bigint; sales: bigint } {
  const out = { services: 0n, sales: 0n };
  for (const acts of byDay.values()) for (const [a, v] of acts) out[groupOf(a)] += v;
  return out;
}
