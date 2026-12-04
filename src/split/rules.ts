import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Partner, Project, SplitRule, Workspace } from "@/db/schema";
import { compile, compareMonths, FormulaError, parseMonth, ruleFormula, type MonthKey, type RuleSpec, type RuleVersion } from "@/engine";
import { audit } from "@/lib/audit";
import { savePartner } from "@/partners/store";
import { loadLocks } from "./locks";

/**
 * A project's Split (UF-12 to UF-15): the partners on it, in order, and the
 * versions of each partner's rule. A change adds a version from its
 * Effective from month, so earlier months keep the rule they had.
 */

export class SplitError extends Error {
  readonly formulaError: FormulaError | null;
  constructor(code: string, formulaError: FormulaError | null = null) {
    super(code);
    this.formulaError = formulaError;
  }
}

export type PartnerOnProject = { partner: Partner; position: number };

export async function projectPartners(projectId: string): Promise<PartnerOnProject[]> {
  const rows = await db
    .select({ partner: schema.partner, position: schema.projectPartner.position })
    .from(schema.projectPartner)
    .innerJoin(schema.partner, eq(schema.projectPartner.partnerId, schema.partner.id))
    .where(eq(schema.projectPartner.projectId, projectId))
    .orderBy(asc(schema.projectPartner.position), asc(schema.partner.name));
  return rows;
}

/** Every partner on every project of the workspace, for lists. */
export async function partnersByProject(workspaceId: string): Promise<Map<string, PartnerOnProject[]>> {
  const rows = await db
    .select({ projectId: schema.projectPartner.projectId, partner: schema.partner, position: schema.projectPartner.position })
    .from(schema.projectPartner)
    .innerJoin(schema.partner, eq(schema.projectPartner.partnerId, schema.partner.id))
    .where(eq(schema.projectPartner.workspaceId, workspaceId))
    .orderBy(asc(schema.projectPartner.position));
  const out = new Map<string, PartnerOnProject[]>();
  for (const r of rows) out.set(r.projectId, [...(out.get(r.projectId) ?? []), { partner: r.partner, position: r.position }]);
  return out;
}

/** UF-12: Add partner → an existing partner, or a new one by name and optional email. Listed at $0 until a rule. */
export async function addPartnerToProject(
  workspace: Workspace,
  actorUserId: string | null,
  project: Project,
  who: { partnerId: string } | { name: string; email: string | null },
): Promise<Partner> {
  let partner: Partner | undefined;
  if ("partnerId" in who) {
    [partner] = await db
      .select()
      .from(schema.partner)
      .where(and(eq(schema.partner.id, who.partnerId), eq(schema.partner.workspaceId, workspace.id), isNull(schema.partner.archivedAt)))
      .limit(1);
    if (!partner) throw new SplitError("partner");
  } else {
    partner = await savePartner(workspace.id, actorUserId, null, who);
  }
  const [{ next } = { next: 0 }] = await db
    .select({ next: sql<number>`coalesce(max(${schema.projectPartner.position}) + 1, 0)::int` })
    .from(schema.projectPartner)
    .where(eq(schema.projectPartner.projectId, project.id));
  await db
    .insert(schema.projectPartner)
    .values({ workspaceId: workspace.id, projectId: project.id, partnerId: partner.id, position: Number(next) })
    .onConflictDoNothing();
  await audit(workspace.id, actorUserId, "split.partner_add", `project:${project.id}`, { after: { partnerId: partner.id, name: partner.name } });
  return partner;
}

export function specOf(row: Pick<SplitRule, "type" | "basis" | "percent" | "formula">): RuleSpec {
  if (row.type === "percent") return { type: "percent", basis: row.basis ?? "profit", percent: row.percent ?? "0" };
  return { type: "formula", formula: row.formula ?? "0" };
}

/** All versions on a project, each carrying its partner's position on the Split. */
export async function ruleVersions(projectId: string): Promise<(RuleVersion & { createdAt: Date })[]> {
  const rows = await db
    .select({ rule: schema.splitRule, position: schema.projectPartner.position })
    .from(schema.splitRule)
    .innerJoin(schema.projectPartner, and(eq(schema.projectPartner.projectId, schema.splitRule.projectId), eq(schema.projectPartner.partnerId, schema.splitRule.partnerId)))
    .where(eq(schema.splitRule.projectId, projectId))
    .orderBy(asc(schema.splitRule.effectiveFrom), asc(schema.splitRule.createdAt));
  return rows.map(({ rule, position }) => ({
    id: rule.id,
    partnerId: rule.partnerId,
    position,
    effectiveFrom: rule.effectiveFrom,
    effectiveTo: rule.effectiveTo,
    rule: specOf(rule),
    createdAt: rule.createdAt,
  }));
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

/** Checks a rule the way the engine will run it: the percent's shape, or the formula's grammar and names. */
export function checkSpec(spec: RuleSpec, micro: boolean): RuleSpec {
  if (spec.type === "percent") {
    const pct = spec.percent.trim().replace(",", ".");
    if (!PERCENT.test(pct) || Number(pct) > 100) throw new SplitError("percent");
    return { ...spec, percent: pct };
  }
  const formula = spec.formula.trim();
  if (formula === "") throw new SplitError("formula");
  try {
    compile(formula, micro);
  } catch (e) {
    if (e instanceof FormulaError) throw new SplitError("formula", e);
    throw e;
  }
  return { type: "formula", formula };
}

/**
 * UF-13 to UF-15: saves a partner's rule from `effectiveFrom`. A version that
 * starts the same month is replaced; otherwise a new one is added and the
 * earlier ones stay for earlier months. A closed month can't take a new rule.
 */
export async function saveRuleVersion(
  workspace: Workspace,
  actorUserId: string | null,
  project: Project,
  partnerId: string,
  spec: RuleSpec,
  effectiveFrom: MonthKey,
): Promise<SplitRule> {
  parseMonth(effectiveFrom);
  const checked = checkSpec(spec, workspace.regime === "micro_fr");
  const locks = await loadLocks(workspace.id);
  if (locks.isClosed(effectiveFrom)) throw new SplitError("closed");
  const [link] = await db
    .select({ position: schema.projectPartner.position })
    .from(schema.projectPartner)
    .where(and(eq(schema.projectPartner.projectId, project.id), eq(schema.projectPartner.partnerId, partnerId)))
    .limit(1);
  if (!link) throw new SplitError("partner");

  const values = {
    type: checked.type,
    basis: checked.type === "percent" ? checked.basis : null,
    percent: checked.type === "percent" ? checked.percent : null,
    formula: checked.type === "formula" ? checked.formula : null,
  };
  const versions = await db
    .select()
    .from(schema.splitRule)
    .where(and(eq(schema.splitRule.projectId, project.id), eq(schema.splitRule.partnerId, partnerId)));
  const same = versions.find((v) => v.effectiveFrom === effectiveFrom);
  const before = versions.filter((v) => compareMonths(v.effectiveFrom, effectiveFrom) <= 0).sort((a, b) => compareMonths(b.effectiveFrom, a.effectiveFrom))[0];
  let row: SplitRule | undefined;
  if (same) {
    [row] = await db.update(schema.splitRule).set({ ...values, createdBy: actorUserId, createdAt: new Date() }).where(eq(schema.splitRule.id, same.id)).returning();
  } else {
    [row] = await db
      .insert(schema.splitRule)
      .values({ workspaceId: workspace.id, projectId: project.id, partnerId, position: link.position, ...values, effectiveFrom, createdBy: actorUserId })
      .returning();
  }
  if (!row) throw new SplitError("insert");
  await audit(workspace.id, actorUserId, "split.rule_save", `project:${project.id}`, {
    before: before ? { partnerId, effectiveFrom: before.effectiveFrom, formula: ruleFormula(specOf(before)) } : null,
    after: { partnerId, effectiveFrom, formula: ruleFormula(checked) },
  });
  return row;
}
