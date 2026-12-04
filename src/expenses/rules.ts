import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ExpenseRule } from "@/db/schema";
import { audit } from "@/lib/audit";
import { ruleMatchFor } from "@/lib/bank";
import { ExpenseError } from "./store";

/**
 * Vendor rules (UF-24): "the vendor contains X" → a project (or Shared) and
 * a category. Saved from the import preview with Always, or on Expenses → Rules.
 */

export type RuleTarget = { projectId: string | null; shared: boolean; category: string | null };

export type RuleRow = ExpenseRule & { projectName: string | null };

export async function listRules(workspaceId: string): Promise<RuleRow[]> {
  const rows = await db
    .select({ rule: schema.expenseRule, projectName: schema.project.name })
    .from(schema.expenseRule)
    .leftJoin(schema.project, eq(schema.expenseRule.projectId, schema.project.id))
    .where(eq(schema.expenseRule.workspaceId, workspaceId))
    .orderBy(schema.expenseRule.match);
  return rows.map((r) => ({ ...r.rule, projectName: r.projectName }));
}

/** Adds the rule, or retargets the one with the same text. */
export async function saveRule(workspaceId: string, actorUserId: string | null, vendor: string, target: RuleTarget): Promise<void> {
  const match = ruleMatchFor(vendor).slice(0, 200);
  if (match === "") throw new ExpenseError("vendor");
  if (target.projectId) {
    const [p] = await db
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(and(eq(schema.project.id, target.projectId), eq(schema.project.workspaceId, workspaceId)))
      .limit(1);
    if (!p) throw new ExpenseError("project");
  }
  const values = { projectId: target.projectId, shared: target.projectId ? false : target.shared, category: target.category?.trim() || null };
  await db
    .insert(schema.expenseRule)
    .values({ workspaceId, match, ...values })
    .onConflictDoUpdate({ target: [schema.expenseRule.workspaceId, schema.expenseRule.match], set: values });
  await audit(workspaceId, actorUserId, "expense_rule.save", `expense_rule:${match}`, { after: values });
}

export async function deleteRule(workspaceId: string, actorUserId: string | null, id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  const [gone] = await db
    .delete(schema.expenseRule)
    .where(and(eq(schema.expenseRule.id, id), eq(schema.expenseRule.workspaceId, workspaceId)))
    .returning();
  if (gone) await audit(workspaceId, actorUserId, "expense_rule.delete", `expense_rule:${gone.match}`, { before: { projectId: gone.projectId, shared: gone.shared, category: gone.category } });
}
