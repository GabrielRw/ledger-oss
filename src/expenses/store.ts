import { and, desc, eq, gte, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Expense, NewExpense, Workspace } from "@/db/schema";
import { getRate } from "@/integrations/fx";
import { convertMinor } from "@/integrations/fx/convert";
import { validCustom, type AllocationMode } from "@/lib/allocation";
import { audit } from "@/lib/audit";
import { isoDay, parseIsoDay, type Day } from "@/lib/calendar";
import { loadLocks } from "@/split/locks";
import { monthOfDay } from "@/split/months";
import { backdateProjectStarts } from "@/ingest/sources";

/**
 * Expenses (SPEC.md → Data model `expense`, UF-22). Every write converts the
 * amount to the base currency at the expense date's rate, keeps the rate, and
 * writes an audit entry.
 */

/** Where an expense goes: one project, Shared across projects, or Unassigned (waiting for a decision). */
export type Placement = { kind: "project"; projectId: string } | { kind: "shared"; allocation: AllocationMode; custom: Record<string, string> | null } | { kind: "unassigned" };

export type ExpenseInput = {
  date: Day;
  amount: bigint;
  currency: string;
  vendor: string;
  category: string | null;
  note: string | null;
  placement: Placement;
  paidByPartnerId: string | null;
  receiptId?: string | null;
  recurringId?: string | null;
  importRef?: string | null;
};

export class ExpenseError extends Error {}

/** Base-currency amount and rate for a day. Same currency: the amount itself. */
export async function toBase(workspace: Workspace, amount: bigint, currency: string, date: Day): Promise<{ amountBase: bigint; fxRate: string | null }> {
  if (currency === workspace.baseCurrency) return { amountBase: amount, fxRate: null };
  const { rate } = await getRate(isoDay(date), currency, workspace.baseCurrency);
  return { amountBase: convertMinor(amount, currency, workspace.baseCurrency, rate), fxRate: rate };
}

function placementColumns(p: Placement): Pick<NewExpense, "projectId" | "shared" | "allocation" | "allocationCustom"> {
  switch (p.kind) {
    case "project":
      return { projectId: p.projectId, shared: false, allocation: null, allocationCustom: null };
    case "shared":
      return { projectId: null, shared: true, allocation: p.allocation, allocationCustom: p.allocation === "custom" ? p.custom : null };
    case "unassigned":
      return { projectId: null, shared: false, allocation: null, allocationCustom: null };
  }
}

async function checkRefs(workspaceId: string, input: ExpenseInput): Promise<void> {
  if (input.placement.kind === "project") {
    const [p] = await db.select({ id: schema.project.id }).from(schema.project).where(and(eq(schema.project.id, input.placement.projectId), eq(schema.project.workspaceId, workspaceId))).limit(1);
    if (!p) throw new ExpenseError("project");
  }
  if (input.placement.kind === "shared" && input.placement.allocation === "custom") {
    const custom = input.placement.custom ?? {};
    if (!validCustom(custom)) throw new ExpenseError("custom");
    const ids = Object.keys(custom);
    const found = await db.select({ id: schema.project.id }).from(schema.project).where(and(eq(schema.project.workspaceId, workspaceId), inArray(schema.project.id, ids)));
    if (found.length !== ids.length) throw new ExpenseError("project");
  }
  if (input.paidByPartnerId) {
    const [p] = await db.select({ id: schema.partner.id }).from(schema.partner).where(and(eq(schema.partner.id, input.paidByPartnerId), eq(schema.partner.workspaceId, workspaceId))).limit(1);
    if (!p) throw new ExpenseError("partner");
  }
  if (input.vendor.trim() === "") throw new ExpenseError("vendor");
  if (input.amount === 0n) throw new ExpenseError("amount");
}

/** Closed months never change (UF-26): no expense can be added to, moved into or out of one. */
async function checkOpen(workspaceId: string, ...days: Day[]): Promise<void> {
  const locks = await loadLocks(workspaceId);
  if (days.some((d) => locks.isClosed(monthOfDay(d)))) throw new ExpenseError("closed");
}

export async function createExpense(workspace: Workspace, actorUserId: string | null, input: ExpenseInput): Promise<Expense> {
  await checkRefs(workspace.id, input);
  await checkOpen(workspace.id, input.date);
  const { amountBase, fxRate } = await toBase(workspace, input.amount, input.currency, input.date);
  const [row] = await db
    .insert(schema.expense)
    .values({
      workspaceId: workspace.id,
      ...placementColumns(input.placement),
      date: isoDay(input.date),
      amount: input.amount,
      currency: input.currency,
      fxRate,
      amountBase,
      vendor: input.vendor.trim(),
      category: input.category?.trim() || null,
      note: input.note?.trim() || null,
      paidByPartnerId: input.paidByPartnerId,
      receiptId: input.receiptId ?? null,
      recurringId: input.recurringId ?? null,
      importRef: input.importRef ?? null,
    })
    .returning();
  if (!row) throw new ExpenseError("insert");
  await audit(workspace.id, actorUserId, "expense.create", `expense:${row.id}`, { after: { amount: row.amount, currency: row.currency, date: row.date, vendor: row.vendor } });
  // An expense before a project's first sale moves its start back, so the split counts it.
  await backdateProjectStarts(workspace.id);
  return row;
}

export async function updateExpense(workspace: Workspace, actorUserId: string | null, id: string, input: ExpenseInput): Promise<Expense> {
  const before = await getExpense(workspace.id, id);
  if (!before) throw new ExpenseError("missing");
  await checkRefs(workspace.id, input);
  await checkOpen(workspace.id, input.date, parseIsoDay(before.date) as Day);
  const { amountBase, fxRate } = await toBase(workspace, input.amount, input.currency, input.date);
  const [row] = await db
    .update(schema.expense)
    .set({
      ...placementColumns(input.placement),
      date: isoDay(input.date),
      amount: input.amount,
      currency: input.currency,
      fxRate,
      amountBase,
      vendor: input.vendor.trim(),
      category: input.category?.trim() || null,
      note: input.note?.trim() || null,
      paidByPartnerId: input.paidByPartnerId,
      ...(input.receiptId !== undefined ? { receiptId: input.receiptId } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(schema.expense.id, id), eq(schema.expense.workspaceId, workspace.id)))
    .returning();
  if (!row) throw new ExpenseError("missing");
  await audit(workspace.id, actorUserId, "expense.update", `expense:${id}`, {
    before: { amount: before.amount, currency: before.currency, date: before.date, projectId: before.projectId, shared: before.shared },
    after: { amount: row.amount, currency: row.currency, date: row.date, projectId: row.projectId, shared: row.shared },
  });
  await backdateProjectStarts(workspace.id);
  return row;
}

export async function deleteExpense(workspace: Workspace, actorUserId: string | null, id: string): Promise<void> {
  const before = await getExpense(workspace.id, id);
  if (!before) return;
  await checkOpen(workspace.id, parseIsoDay(before.date) as Day);
  await db.delete(schema.expense).where(and(eq(schema.expense.id, id), eq(schema.expense.workspaceId, workspace.id)));
  await audit(workspace.id, actorUserId, "expense.delete", `expense:${id}`, { before: { amount: before.amount, currency: before.currency, date: before.date, vendor: before.vendor } });
}

export async function getExpense(workspaceId: string, id: string): Promise<Expense | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select().from(schema.expense).where(and(eq(schema.expense.id, id), eq(schema.expense.workspaceId, workspaceId))).limit(1);
  return row ?? null;
}

export type ExpenseTab = "all" | "shared" | "unassigned";

export type ExpenseRow = Expense & { projectName: string | null; partnerName: string | null };

export async function listExpenses(
  workspaceId: string,
  f: { tab?: ExpenseTab; projectId?: string | null; from?: Day | null; to?: Day | null; limit?: number } = {},
): Promise<ExpenseRow[]> {
  const where: (SQL | undefined)[] = [eq(schema.expense.workspaceId, workspaceId)];
  if (f.tab === "shared") where.push(eq(schema.expense.shared, true));
  if (f.tab === "unassigned") where.push(and(isNull(schema.expense.projectId), eq(schema.expense.shared, false)));
  if (f.projectId) where.push(eq(schema.expense.projectId, f.projectId));
  if (f.from !== null && f.from !== undefined) where.push(gte(schema.expense.date, isoDay(f.from)));
  if (f.to !== null && f.to !== undefined) where.push(lte(schema.expense.date, isoDay(f.to)));
  const rows = await db
    .select({ expense: schema.expense, projectName: schema.project.name, partnerName: schema.partner.name })
    .from(schema.expense)
    .leftJoin(schema.project, eq(schema.expense.projectId, schema.project.id))
    .leftJoin(schema.partner, eq(schema.expense.paidByPartnerId, schema.partner.id))
    .where(and(...where))
    .orderBy(desc(schema.expense.date), desc(schema.expense.createdAt))
    .limit(f.limit ?? 500);
  return rows.map((r) => ({ ...r.expense, projectName: r.projectName, partnerName: r.partnerName }));
}

export async function countUnassigned(workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.expense)
    .where(and(eq(schema.expense.workspaceId, workspaceId), isNull(schema.expense.projectId), eq(schema.expense.shared, false)));
  return Number(row?.n ?? 0);
}

/** Distinct categories already used, for the field's suggestions. */
export async function listCategories(workspaceId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ category: schema.expense.category })
    .from(schema.expense)
    .where(and(eq(schema.expense.workspaceId, workspaceId), sql`${schema.expense.category} is not null`))
    .orderBy(schema.expense.category);
  return rows.map((r) => r.category as string);
}

/* --------------------------------- files --------------------------------- */

/** 10 MB, or 4 MB on Vercel, whose functions refuse request bodies over 4.5 MB. */
export const MAX_FILE_BYTES = (process.env.VERCEL ? 4 : 10) * 1024 * 1024;
const FILE_TYPES = /^(image\/(png|jpeg|gif|webp|heic|heif)|application\/pdf)$/;

/** Stores a receipt or proof: images and PDFs up to 10 MB. */
export async function storeFile(workspaceId: string, f: File): Promise<string> {
  if (f.size === 0 || f.size > MAX_FILE_BYTES) throw new ExpenseError("file_size");
  const type = f.type || "application/octet-stream";
  if (!FILE_TYPES.test(type)) throw new ExpenseError("file_type");
  const data = Buffer.from(await f.arrayBuffer());
  const [row] = await db.insert(schema.file).values({ workspaceId, filename: f.name.slice(0, 200) || "file", contentType: type, size: data.length, data }).returning({ id: schema.file.id });
  if (!row) throw new ExpenseError("file");
  return row.id;
}

export async function getFile(workspaceId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select().from(schema.file).where(and(eq(schema.file.id, id), eq(schema.file.workspaceId, workspaceId))).limit(1);
  return row ?? null;
}

export async function fileNames(workspaceId: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({ id: schema.file.id, filename: schema.file.filename }).from(schema.file).where(and(eq(schema.file.workspaceId, workspaceId), inArray(schema.file.id, [...ids])));
  return new Map(rows.map((r) => [r.id, r.filename]));
}

/** Expenses dated in [from, to], for totals. Only the columns allocation needs. */
export async function expensesBetween(workspaceId: string, from: Day, to: Day) {
  return db
    .select({
      id: schema.expense.id,
      projectId: schema.expense.projectId,
      shared: schema.expense.shared,
      allocation: schema.expense.allocation,
      allocationCustom: schema.expense.allocationCustom,
      amountBase: schema.expense.amountBase,
      date: schema.expense.date,
      paidByPartnerId: schema.expense.paidByPartnerId,
    })
    .from(schema.expense)
    .where(and(eq(schema.expense.workspaceId, workspaceId), gte(schema.expense.date, isoDay(from)), lte(schema.expense.date, isoDay(to))));
}

export function expenseDay(e: { date: string }): Day {
  return parseIsoDay(e.date) as Day;
}
