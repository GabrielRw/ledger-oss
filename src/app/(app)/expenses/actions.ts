"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { importExpenses, importStatuses, type RowStatus } from "@/expenses/import";
import { archiveRecurring, createRecurring } from "@/expenses/recurring";
import { deleteRule, saveRule } from "@/expenses/rules";
import { createExpense, deleteExpense, ExpenseError, storeFile, updateExpense, type ExpenseInput, type Placement } from "@/expenses/store";
import { ALLOCATION_MODES, type AllocationMode } from "@/lib/allocation";
import { audit } from "@/lib/audit";
import { parseTypedAmount } from "@/lib/bank";
import { parseIsoDay } from "@/lib/calendar";
import { requireCurrent } from "@/lib/current";
import { parseImportRows } from "@/lib/import-rows";
import { SUPPORTED_CURRENCIES } from "@/lib/workspace";
import { loadLocks } from "@/split/locks";
import { backdateProjectStarts } from "@/ingest/sources";

/**
 * Expenses (UF-22 to UF-25). Every action checks the session, refuses
 * partners (read-only), validates against the workspace, and leaves an
 * audit entry through the store.
 */

/** A field that failed, so the form can mark it; never a sentence (DESIGN.md §8). */
export type ExpenseField = "amount" | "currency" | "date" | "vendor" | "project" | "custom" | "partner" | "receipt" | "repeat";
export type ExpenseState = { saved?: number; deleted?: true; error?: ExpenseField | "read_only" | "invalid"; id?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const text = (form: FormData, key: string, max = 200) => String(form.get(key) ?? "").slice(0, max);

function revalidate() {
  revalidatePath("/expenses", "layout");
  revalidatePath("/");
}

/** Only the owner changes anything; partners and accountants read (TEAM-1). */
async function writable() {
  const current = await requireCurrent();
  return current.workspace.role === "owner" ? current : null;
}

/** Project select: "" Unassigned, "shared", or a project id. */
function placementFrom(form: FormData, fallback: AllocationMode): Placement | ExpenseField {
  const target = text(form, "target", 40);
  if (target === "") return { kind: "unassigned" };
  if (target === "shared") {
    const mode = text(form, "allocation", 20);
    const allocation = (ALLOCATION_MODES as readonly string[]).includes(mode) ? (mode as AllocationMode) : fallback;
    let custom: Record<string, string> | null = null;
    if (allocation === "custom") {
      custom = {};
      for (const [key, value] of form.entries()) {
        if (!key.startsWith("custom:") || typeof value !== "string") continue;
        const id = key.slice(7);
        const pct = value.trim().replace(",", ".");
        if (UUID.test(id) && pct !== "") custom[id] = pct;
      }
    }
    return { kind: "shared", allocation, custom };
  }
  return UUID.test(target) ? { kind: "project", projectId: target } : "project";
}

const STORE_ERRORS: Record<string, ExpenseField> = {
  closed: "date",
  project: "project",
  custom: "custom",
  partner: "partner",
  vendor: "vendor",
  amount: "amount",
  file_size: "receipt",
  file_type: "receipt",
  file: "receipt",
};

function fail(e: unknown): ExpenseState {
  if (e instanceof ExpenseError) return { error: STORE_ERRORS[e.message] ?? "invalid" };
  // No FX rate for that currency on that day.
  if (e instanceof Error && /rate/i.test(e.message)) return { error: "currency" };
  throw e;
}

/** UF-22 / UF-23: add or edit an expense; with Repeat, a recurring template that posts on its own. */
export async function saveExpense(prev: ExpenseState, form: FormData): Promise<ExpenseState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  const { workspace, session } = current;

  const id = text(form, "id", 40);
  const currency = text(form, "currency", 3).toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(currency)) return { error: "currency" };
  const amount = parseTypedAmount(text(form, "amount", 40), workspace.locale === "fr-FR" ? "fr-FR" : "en-US", currency);
  if (amount === null || amount === 0n) return { error: "amount" };
  const date = parseIsoDay(text(form, "date", 10));
  if (date === null) return { error: "date" };
  const vendor = text(form, "vendor").trim();
  if (vendor === "") return { error: "vendor" };
  const placement = placementFrom(form, workspace.sharedAllocation);
  if (typeof placement === "string") return { error: placement };
  const paidBy = text(form, "paidBy", 40);
  if (paidBy !== "" && !UUID.test(paidBy)) return { error: "partner" };
  const repeat = text(form, "repeat", 10);
  if (repeat !== "" && repeat !== "monthly" && repeat !== "yearly") return { error: "repeat" };

  const input: ExpenseInput = {
    date,
    amount,
    currency,
    vendor,
    category: text(form, "category", 100).trim() || null,
    note: text(form, "note", 2000).trim() || null,
    placement,
    paidByPartnerId: paidBy || null,
  };

  try {
    const receipt = form.get("receipt");
    if (receipt instanceof File && receipt.size > 0) input.receiptId = await storeFile(workspace.id, receipt);

    if (id === "" && repeat !== "") {
      const template = await createRecurring(workspace, session.user.id, { ...input, cadence: repeat, amortize: form.get("amortize") === "on", endDate: null });
      // The first posting keeps the receipt that came with it.
      if (input.receiptId) {
        await db
          .update(schema.expense)
          .set({ receiptId: input.receiptId })
          .where(and(eq(schema.expense.workspaceId, workspace.id), eq(schema.expense.importRef, `recurring:${template.id}:0`)));
      }
      revalidate();
      return { saved: (prev.saved ?? 0) + 1 };
    }

    const row = id === "" ? await createExpense(workspace, session.user.id, input) : UUID.test(id) ? await updateExpense(workspace, session.user.id, id, input) : null;
    if (!row) return { error: "invalid" };
    revalidate();
    return { saved: (prev.saved ?? 0) + 1, id: row.id };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteExpenseAction(_prev: ExpenseState, form: FormData): Promise<ExpenseState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  const id = text(form, "id", 40);
  if (!UUID.test(id)) return { error: "invalid" };
  try {
    await deleteExpense(current.workspace, current.session.user.id, id);
  } catch (e) {
    return fail(e);
  }
  revalidate();
  return { deleted: true };
}

export type AssignState = { saved?: number; error?: string };

/** Unassigned → a project or Shared, for the selected rows. */
export async function assignExpenses(prev: AssignState, form: FormData): Promise<AssignState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  const { workspace, session } = current;
  const ids = text(form, "ids", 40_000)
    .split(",")
    .filter((s) => UUID.test(s));
  const placement = placementFrom(form, workspace.sharedAllocation);
  if (ids.length === 0 || typeof placement === "string") return { error: "invalid" };
  if (placement.kind === "project") {
    const [p] = await db
      .select({ id: schema.project.id })
      .from(schema.project)
      .where(and(eq(schema.project.id, placement.projectId), eq(schema.project.workspaceId, workspace.id)))
      .limit(1);
    if (!p) return { error: "invalid" };
  }
  const dates = await db
    .select({ date: schema.expense.date })
    .from(schema.expense)
    .where(and(eq(schema.expense.workspaceId, workspace.id), inArray(schema.expense.id, ids)));
  const locks = await loadLocks(workspace.id);
  if (dates.some((d) => locks.isClosed(d.date.slice(0, 7)))) return { error: "closed" };
  const values =
    placement.kind === "project"
      ? { projectId: placement.projectId, shared: false, allocation: null, allocationCustom: null }
      : placement.kind === "shared"
        ? { projectId: null, shared: true, allocation: placement.allocation, allocationCustom: null }
        : { projectId: null, shared: false, allocation: null, allocationCustom: null };
  const done = await db
    .update(schema.expense)
    .set({ ...values, updatedAt: new Date() })
    .where(and(eq(schema.expense.workspaceId, workspace.id), inArray(schema.expense.id, ids)))
    .returning({ id: schema.expense.id });
  await backdateProjectStarts(workspace.id);
  await audit(workspace.id, session.user.id, "expenses.assign", placement.kind === "project" ? `project:${placement.projectId}` : placement.kind, { after: { expenses: done.map((d) => d.id) } });
  revalidate();
  return { saved: (prev.saved ?? 0) + 1 };
}

export async function archiveRecurringAction(_prev: ExpenseState, form: FormData): Promise<ExpenseState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  const id = text(form, "id", 40);
  if (!UUID.test(id)) return { error: "invalid" };
  await archiveRecurring(current.workspace, current.session.user.id, id);
  revalidate();
  return { deleted: true };
}

/* --------------------------------- import --------------------------------- */

export type ImportState = { added?: number; skipped?: number; error?: "read_only" | "invalid" | "currency" | "project" };

/** For the preview: rows an earlier import already added, and rows dated in a closed month. */
export async function checkImport(currency: string, rowsJson: string): Promise<RowStatus[] | null> {
  const { workspace } = await requireCurrent();
  if (workspace.role !== "owner") return null;
  const rows = parseImportRows(rowsJson);
  if (!rows || !SUPPORTED_CURRENCIES.includes(currency)) return null;
  return importStatuses(workspace.id, currency, rows);
}

/** UF-24: the checked preview rows become expenses; Always rows save their rule. */
export async function importAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  const currency = text(form, "currency", 3).toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(currency)) return { error: "currency" };
  const rows = parseImportRows(text(form, "rows", 2_000_000));
  if (!rows) return { error: "invalid" };
  try {
    const result = await importExpenses(current.workspace, current.session.user.id, currency, rows);
    revalidate();
    return result;
  } catch (e) {
    if (e instanceof ExpenseError) return { error: "project" };
    if (e instanceof Error && /rate/i.test(e.message)) return { error: "currency" };
    throw e;
  }
}

/* ---------------------------------- rules --------------------------------- */

export async function saveRuleAction(prev: ExpenseState, form: FormData): Promise<ExpenseState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  const vendor = text(form, "vendor").trim();
  if (vendor === "") return { error: "vendor" };
  const target = text(form, "target", 40);
  if (target !== "" && target !== "shared" && !UUID.test(target)) return { error: "project" };
  const previous = text(form, "id", 40);
  try {
    if (UUID.test(previous)) await deleteRule(current.workspace.id, current.session.user.id, previous);
    await saveRule(current.workspace.id, current.session.user.id, vendor, {
      projectId: target !== "" && target !== "shared" ? target : null,
      shared: target === "shared",
      category: text(form, "category", 100).trim() || null,
    });
  } catch (e) {
    return fail(e);
  }
  revalidate();
  return { saved: (prev.saved ?? 0) + 1 };
}

export async function deleteRuleAction(_prev: ExpenseState, form: FormData): Promise<ExpenseState> {
  const current = await writable();
  if (!current) return { error: "read_only" };
  await deleteRule(current.workspace.id, current.session.user.id, text(form, "id", 40));
  revalidate();
  return { deleted: true };
}
