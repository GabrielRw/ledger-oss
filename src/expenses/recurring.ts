import { and, desc, eq, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import type { RecurringExpense, Workspace } from "@/db/schema";
import { audit } from "@/lib/audit";
import { dayIn, isoDay, parseIsoDay, type Day } from "@/lib/calendar";
import { duePostings, occurrenceDate, type Cadence, type RecurringSpec } from "@/lib/recurrence";
import { loadLocks } from "@/split/locks";
import { firstDayOf, monthOfDay } from "@/split/months";
import { ExpenseError, toBase, type ExpenseInput, type Placement } from "./store";
import { backdateProjectStarts } from "@/ingest/sources";

/**
 * Recurring expenses (UF-23): a template posts real expenses on its dates,
 * from the job every hour and right away when saved with a past start date.
 * Each posting carries `recurring:<id>:<n>` as its import reference, so two
 * runs at once can't post the same month twice.
 */

export type RecurringInput = ExpenseInput & { cadence: Cadence; amortize: boolean; endDate: Day | null };

function specOf(t: RecurringExpense): RecurringSpec {
  return {
    cadence: t.cadence,
    amortize: t.amortize,
    amount: t.amount,
    startDate: parseIsoDay(t.startDate) as Day,
    endDate: t.endDate ? (parseIsoDay(t.endDate) as Day) : null,
    posted: t.posted,
  };
}

function placementOf(t: Pick<RecurringExpense, "projectId" | "shared" | "allocation" | "allocationCustom">): Placement {
  if (t.projectId) return { kind: "project", projectId: t.projectId };
  if (t.shared) return { kind: "shared", allocation: t.allocation ?? "even", custom: t.allocationCustom ?? null };
  return { kind: "unassigned" };
}

export async function createRecurring(workspace: Workspace, actorUserId: string | null, input: RecurringInput): Promise<RecurringExpense> {
  if (input.vendor.trim() === "") throw new ExpenseError("vendor");
  if (input.amount === 0n) throw new ExpenseError("amount");
  const p = input.placement;
  const [row] = await db
    .insert(schema.recurringExpense)
    .values({
      workspaceId: workspace.id,
      projectId: p.kind === "project" ? p.projectId : null,
      shared: p.kind === "shared",
      allocation: p.kind === "shared" ? p.allocation : null,
      allocationCustom: p.kind === "shared" && p.allocation === "custom" ? p.custom : null,
      amount: input.amount,
      currency: input.currency,
      vendor: input.vendor.trim(),
      category: input.category?.trim() || null,
      note: input.note?.trim() || null,
      paidByPartnerId: input.paidByPartnerId,
      cadence: input.cadence,
      amortize: input.cadence === "yearly" && input.amortize,
      startDate: isoDay(input.date),
      nextDate: isoDay(input.date),
      endDate: input.endDate ? isoDay(input.endDate) : null,
    })
    .returning();
  if (!row) throw new ExpenseError("insert");
  await audit(workspace.id, actorUserId, "recurring.create", `recurring:${row.id}`, { after: { amount: row.amount, currency: row.currency, cadence: row.cadence, amortize: row.amortize } });
  await postDue(workspace, row);
  return row;
}

/** Posts every due occurrence of one template, oldest first. Returns how many were added. */
export async function postDue(workspace: Workspace, template: RecurringExpense, now = new Date()): Promise<number> {
  if (!template.active) return 0;
  const today = dayIn(now, workspace.timezone);
  const due = duePostings(specOf(template), today);
  let added = 0;
  const placement = placementOf(template);
  const locks = await loadLocks(workspace.id);
  for (const posting of due) {
    // A date in a closed month (the job was down) posts on the first day of the next open month.
    const month = monthOfDay(posting.date);
    const date = locks.isClosed(month) ? firstDayOf(locks.openFrom(month)) : posting.date;
    const { amountBase, fxRate } = await toBase(workspace, posting.amount, template.currency, date);
    const inserted = await db
      .insert(schema.expense)
      .values({
        workspaceId: workspace.id,
        projectId: placement.kind === "project" ? placement.projectId : null,
        shared: placement.kind === "shared",
        allocation: placement.kind === "shared" ? placement.allocation : null,
        allocationCustom: placement.kind === "shared" ? placement.custom : null,
        date: isoDay(date),
        amount: posting.amount,
        currency: template.currency,
        fxRate,
        amountBase,
        vendor: template.vendor,
        category: template.category,
        note: template.note,
        paidByPartnerId: template.paidByPartnerId,
        recurringId: template.id,
        importRef: `recurring:${template.id}:${posting.n}`,
      })
      .onConflictDoNothing()
      .returning({ id: schema.expense.id });
    if (inserted.length > 0) added++;
  }
  if (due.length > 0) {
    const posted = (due[due.length - 1] as { n: number }).n + 1;
    const spec = { ...specOf(template), posted };
    const next = occurrenceDate(spec, posted);
    const ended = spec.endDate !== null && next > spec.endDate;
    await db
      .update(schema.recurringExpense)
      .set({ posted, nextDate: isoDay(next), active: !ended, updatedAt: new Date() })
      .where(eq(schema.recurringExpense.id, template.id));
  }
  if (added > 0) await backdateProjectStarts(workspace.id);
  return added;
}

/** The job: every active template whose next date has come, in every workspace. */
export async function postAllDue(now = new Date()): Promise<number> {
  const rows = await db
    .select({ template: schema.recurringExpense, workspace: schema.workspace })
    .from(schema.recurringExpense)
    .innerJoin(schema.workspace, eq(schema.recurringExpense.workspaceId, schema.workspace.id))
    .where(and(eq(schema.recurringExpense.active, true), lte(schema.recurringExpense.nextDate, isoDay(dayIn(now, "Pacific/Kiritimati")))));
  let total = 0;
  for (const { template, workspace } of rows) total += await postDue(workspace, template, now);
  return total;
}

/** Templates still posting, next one first. Archived and ended ones drop off; what they posted stays. */
export async function listRecurring(workspaceId: string) {
  return db
    .select({ template: schema.recurringExpense, projectName: schema.project.name, partnerName: schema.partner.name })
    .from(schema.recurringExpense)
    .leftJoin(schema.project, eq(schema.recurringExpense.projectId, schema.project.id))
    .leftJoin(schema.partner, eq(schema.recurringExpense.paidByPartnerId, schema.partner.id))
    .where(and(eq(schema.recurringExpense.workspaceId, workspaceId), eq(schema.recurringExpense.active, true)))
    .orderBy(schema.recurringExpense.nextDate, desc(schema.recurringExpense.createdAt));
}

/** Stops future postings; what was posted stays. */
export async function archiveRecurring(workspace: Workspace, actorUserId: string | null, id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  await db
    .update(schema.recurringExpense)
    .set({ active: false, updatedAt: new Date() })
    .where(and(eq(schema.recurringExpense.id, id), eq(schema.recurringExpense.workspaceId, workspace.id)));
  await audit(workspace.id, actorUserId, "recurring.archive", `recurring:${id}`);
}
