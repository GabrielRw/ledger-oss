import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Period, Project, Workspace } from "@/db/schema";
import {
  compareMonths,
  computeMonth,
  INITIAL_STATE,
  monthKey,
  monthOf,
  monthRange,
  resolveRules,
  RuleError,
  type CarriedState,
  type MonthFigures,
  type MonthKey,
  type MonthResult,
  type ProjectSettings,
  type RuleVersion,
} from "@/engine";
import { minorUnitDigits } from "@/lib/format";
import { decodeFigures, decodeResult, decodeState } from "./codec";
import { monthFigures, zeroFigures } from "./figures";
import { partnersByProject, ruleVersions, type PartnerOnProject } from "./rules";

/**
 * Runs the split engine over a project's months (SPEC.md → Split engine):
 * closed months read back what they closed with, open months are computed
 * from the ledger with the rule versions in force, carrying state forward.
 */

export type MonthRow = {
  month: MonthKey;
  closed: boolean;
  figures: MonthFigures;
  result: MonthResult | null;
  /** A formula failed this month (or an earlier one, so nothing after it can be computed). */
  error: RuleError | null;
};

export type ProjectRun = {
  project: Project;
  settings: ProjectSettings;
  versions: RuleVersion[];
  partners: PartnerOnProject[];
  months: MonthRow[];
};

export function startMonthOf(project: Pick<Project, "startDate">): MonthKey {
  return project.startDate.slice(0, 7);
}

export function settingsFor(workspace: Workspace, project: Project): ProjectSettings {
  return {
    startMonth: startMonthOf(project),
    lossRule: project.lossRule,
    reimburseFirst: project.reimburseFirst,
    micro: workspace.regime === "micro_fr",
    minorDigits: minorUnitDigits(workspace.baseCurrency),
  };
}

export function currentMonth(workspace: Pick<Workspace, "timezone">, now = new Date()): MonthKey {
  return monthOf(now, workspace.timezone);
}

/** Runs each project from its start month through `through` (default: this month). */
export async function runProjects(workspace: Workspace, projects: readonly Project[], through?: MonthKey, now = new Date()): Promise<Map<string, ProjectRun>> {
  const out = new Map<string, ProjectRun>();
  const last = through ?? currentMonth(workspace, now);
  const live = projects.filter((p) => compareMonths(startMonthOf(p), last) <= 0);
  for (const p of projects) {
    if (!live.includes(p)) out.set(p.id, { project: p, settings: settingsFor(workspace, p), versions: [], partners: [], months: [] });
  }
  if (live.length === 0) return out;

  const first = live.map(startMonthOf).sort(compareMonths)[0] as MonthKey;
  const ids = live.map((p) => p.id);
  const [figures, periods, partners, versions] = await Promise.all([
    monthFigures(workspace, ids, first, last, now),
    db
      .select()
      .from(schema.period)
      .where(and(eq(schema.period.workspaceId, workspace.id), inArray(schema.period.projectId, ids), eq(schema.period.status, "closed"))),
    partnersByProject(workspace.id),
    Promise.all(ids.map((id) => ruleVersions(id))),
  ]);
  const closedBy = new Map<string, Period>(periods.map((p) => [`${p.projectId}|${p.month}`, p]));

  live.forEach((project, i) => {
    const settings = settingsFor(workspace, project);
    const projectVersions = versions[i] ?? [];
    const months: MonthRow[] = [];
    let state: CarriedState = INITIAL_STATE;
    let failed: RuleError | null = null;
    for (const month of monthRange(settings.startMonth, last)) {
      const closed = closedBy.get(`${project.id}|${month}`);
      if (closed) {
        const st = decodeState(closed.state);
        const totals = (closed.totals ?? {}) as { figures?: unknown; result?: unknown };
        months.push({ month, closed: true, figures: decodeFigures(totals.figures), result: decodeResult(totals.result, st), error: null });
        state = st;
        continue;
      }
      const f = figures.get(project.id)?.get(month) ?? zeroFigures();
      if (failed) {
        months.push({ month, closed: false, figures: f, result: null, error: failed });
        continue;
      }
      try {
        const result = computeMonth(settings, month, f, resolveRules(projectVersions, month), state);
        months.push({ month, closed: false, figures: f, result, error: null });
        state = result.state;
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        failed = e;
        months.push({ month, closed: false, figures: f, result: null, error: e });
      }
    }
    out.set(project.id, { project, settings, versions: projectVersions, partners: partners.get(project.id) ?? [], months });
  });
  return out;
}

export async function runProject(workspace: Workspace, project: Project, through?: MonthKey, now = new Date()): Promise<ProjectRun> {
  return (await runProjects(workspace, [project], through, now)).get(project.id) as ProjectRun;
}

/** The row for a month, if the project had started by then. */
export function monthRow(run: ProjectRun, month: MonthKey): MonthRow | null {
  return run.months.find((m) => m.month === month) ?? null;
}

/** What a partner has accrued on the project through the last month run: every share and reimbursement. */
export function accrued(run: ProjectRun, partnerId: string): bigint {
  let total = 0n;
  for (const m of run.months) for (const p of m.result?.partners ?? []) if (p.partnerId === partnerId) total += p.total;
  return total;
}

/** A partner's total in one month (0 when no rule gave them anything). */
export function partnerTotal(row: MonthRow | null, partnerId: string): bigint {
  return row?.result?.partners.find((p) => p.partnerId === partnerId)?.total ?? 0n;
}

export function previousMonth(month: MonthKey): MonthKey {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? monthKey(y - 1, 12) : monthKey(y, m - 1);
}
