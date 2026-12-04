import { eq } from "drizzle-orm";
import { cache } from "react";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import type { Rational } from "@/engine";
import { day, dayIn, isoDay, ymd, type Day } from "@/lib/calendar";
import { declarationPeriods, type DeclarationPeriod } from "./periods";
import { capUse, levelOf, type Activity, type Level } from "./rates";
import { isMicro, loadMicro, receivedByDay, sumContributions, ytdByGroup, type Micro } from "./store";

/**
 * Where a micro-entreprise stands today (UF-41, UF-42, UF-44): year-to-date
 * received against the revenue cap and the VAT threshold, the declaration
 * to make next, and whether this year's rates are confirmed.
 */

export type ThresholdKind = "revenue_cap" | "vat_threshold";
export type Threshold = { kind: ThresholdKind; used: bigint; limit: bigint; ratio: Rational; level: Level };

export type PeriodFigures = {
  period: DeclarationPeriod;
  byActivity: { activity: Activity; received: bigint; contributions: bigint }[];
  received: bigint;
  contributions: bigint;
  declaration: { declaredAt: Date; paid: bigint } | null;
};

export type MicroStatus = {
  today: Day;
  year: number;
  thresholds: Threshold[];
  /** The oldest ended period not declared yet, else the period in progress. */
  toDeclare: PeriodFigures | null;
  ratesConfirmed: boolean;
};

/** Received and contributions per period and activity (each activity rounded once), with what was declared. */
export async function periodFigures(workspace: Workspace, micro: Micro, periods: readonly DeclarationPeriod[]): Promise<PeriodFigures[]> {
  if (periods.length === 0) return [];
  const from = periods[0]?.start as Day;
  const to = periods[periods.length - 1]?.end as Day;
  const [byDay, declared] = await Promise.all([
    receivedByDay(workspace, from, to),
    db.select().from(schema.declaration).where(eq(schema.declaration.workspaceId, workspace.id)),
  ]);
  const declarations = new Map(declared.map((d) => [d.period, d]));
  return periods.map((period) => {
    const sums = sumContributions(micro, byDay, period.start, period.end);
    const byActivity = [...sums].map(([activity, v]) => ({ activity, ...v })).sort((a, b) => a.activity.localeCompare(b.activity));
    const d = declarations.get(period.key);
    return {
      period,
      byActivity,
      received: byActivity.reduce((s, a) => s + a.received, 0n),
      contributions: byActivity.reduce((s, a) => s + a.contributions, 0n),
      declaration: d ? { declaredAt: d.declaredAt, paid: d.paid } : null,
    };
  });
}

export async function microStatus(workspace: Workspace, micro: Micro, now = new Date()): Promise<MicroStatus> {
  const today = dayIn(now, workspace.timezone);
  const year = ymd(today).y;
  const yearStart = day(year, 1, 1);
  const ytd = ytdByGroup(await receivedByDay(workspace, yearStart, today));
  const thresholds: Threshold[] = [];
  for (const kind of ["revenue_cap", "vat_threshold"] as const) {
    const use = capUse(micro.rows, kind, isoDay(today), ytd);
    if (use) thresholds.push({ kind, ...use, level: levelOf(use.used, use.limit) });
  }
  const periods = declarationPeriods(workspace, today);
  const figures = await periodFigures(workspace, micro, periods);
  const pending = figures.find((f) => f.declaration === null && f.period.end < today) ?? figures.find((f) => f.declaration === null) ?? null;
  return { today, year, thresholds, toDeclare: pending, ratesConfirmed: workspace.ratesConfirmedYear === year };
}

/** For the request being rendered: the layout's banners and Home share one look. Null outside micro mode. */
export const currentMicroStatus = cache(async (workspace: Workspace): Promise<{ micro: Micro; status: MicroStatus } | null> => {
  if (!isMicro(workspace)) return null;
  const micro = await loadMicro(workspace);
  return { micro, status: await microStatus(workspace, micro) };
});
