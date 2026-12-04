import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { audit } from "@/lib/audit";
import { isoDay, type Day } from "@/lib/calendar";
import { fingerprintText, type ImportRow } from "@/lib/import-rows";
import { getRate } from "@/integrations/fx";
import { convertMinor } from "@/integrations/fx/convert";
import { loadLocks } from "@/split/locks";
import { monthOfDay } from "@/split/months";
import { saveRule } from "./rules";
import { ExpenseError } from "./store";
import { backdateProjectStarts } from "@/ingest/sources";

/**
 * CSV import (UF-24): the preview's rows become expenses. Each carries a
 * fingerprint of its bank row, so a second import of the same file, or of an
 * export that overlaps it, adds nothing. Rows marked Always save their rule.
 */

export function importRef(row: Parameters<typeof fingerprintText>[0], currency: string): string {
  return `csv:${createHash("sha256").update(fingerprintText(row, currency)).digest("hex").slice(0, 40)}`;
}

export type RowStatus = "new" | "imported" | "closed";

/** Per row: new, already added by an earlier import, or dated in a closed month (it can't come in). */
export async function importStatuses(workspaceId: string, currency: string, rows: readonly ImportRow[]): Promise<RowStatus[]> {
  const [imported, locks] = await Promise.all([alreadyImported(workspaceId, currency, rows), loadLocks(workspaceId)]);
  return rows.map((r, i) => (imported[i] ? "imported" : locks.isClosed(monthOfDay(r.date)) ? "closed" : "new"));
}

/** Which rows a previous import already added. */
export async function alreadyImported(workspaceId: string, currency: string, rows: readonly ImportRow[]): Promise<boolean[]> {
  const refs = rows.map((r) => importRef(r, currency));
  const found = new Set<string>();
  for (let i = 0; i < refs.length; i += 500) {
    const chunk = refs.slice(i, i + 500);
    const hits = await db
      .select({ ref: schema.expense.importRef })
      .from(schema.expense)
      .where(and(eq(schema.expense.workspaceId, workspaceId), inArray(schema.expense.importRef, chunk)));
    for (const h of hits) if (h.ref) found.add(h.ref);
  }
  return refs.map((r) => found.has(r));
}

export async function importExpenses(workspace: Workspace, actorUserId: string | null, currency: string, rows: readonly ImportRow[]): Promise<{ added: number; skipped: number }> {
  const projectIds = [...new Set(rows.map((r) => r.target).filter((t) => t !== "" && t !== "shared"))];
  if (projectIds.length > 0) {
    const found = await db
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(and(eq(schema.project.workspaceId, workspace.id), inArray(schema.project.id, projectIds)));
    if (found.length !== projectIds.length) throw new ExpenseError("project");
  }

  // One rate lookup per day, then exact conversion per row (the same rounding as a manual expense).
  const rates = new Map<Day, string>();
  const locks = await loadLocks(workspace.id);
  let added = 0;
  for (const r of rows) {
    if (locks.isClosed(monthOfDay(r.date))) continue; // closed months never change

    let amountBase = r.amount;
    let fxRate: string | null = null;
    if (currency !== workspace.baseCurrency) {
      fxRate = rates.get(r.date) ?? (await getRate(isoDay(r.date), currency, workspace.baseCurrency)).rate;
      rates.set(r.date, fxRate);
      amountBase = convertMinor(r.amount, currency, workspace.baseCurrency, fxRate);
    }
    const shared = r.target === "shared";
    const inserted = await db
      .insert(schema.expense)
      .values({
        workspaceId: workspace.id,
        projectId: r.target !== "" && !shared ? r.target : null,
        shared,
        allocation: shared ? workspace.sharedAllocation : null,
        date: isoDay(r.date),
        amount: r.amount,
        currency,
        fxRate,
        amountBase,
        vendor: r.vendor,
        category: r.category,
        note: r.description || null,
        importRef: importRef(r, currency),
      })
      .onConflictDoNothing()
      .returning({ id: schema.expense.id });
    if (inserted.length > 0) added++;
  }
  if (added > 0) await backdateProjectStarts(workspace.id);

  // Always: one rule per vendor text, the last row's choice wins.
  const rules = new Map<string, ImportRow>();
  for (const r of rows) if (r.always) rules.set(r.vendor.toLowerCase(), r);
  for (const r of rules.values()) {
    await saveRule(workspace.id, actorUserId, r.vendor, { projectId: r.target !== "" && r.target !== "shared" ? r.target : null, shared: r.target === "shared", category: r.category });
  }

  await audit(workspace.id, actorUserId, "expenses.import", `workspace:${workspace.id}`, { after: { rows: rows.length, added, currency, rules: rules.size } });
  return { added, skipped: rows.length - added };
}
