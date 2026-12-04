import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Payout, Workspace } from "@/db/schema";
import { parseMonth, type MonthKey } from "@/engine";
import { audit } from "@/lib/audit";
import { isoDay, type Day } from "@/lib/calendar";

/**
 * Payouts (UF-29): money paid to a partner outside the app, recorded here.
 * What's due comes from closed months' allocations; what's owed from every
 * month so far. The app never moves money.
 */

export class PayoutError extends Error {}

export type PayoutRow = Payout & { partnerName: string; projectName: string | null; proofName: string | null };

export async function listPayouts(workspaceId: string, f: { partnerId?: string; projectId?: string } = {}): Promise<PayoutRow[]> {
  const rows = await db
    .select({ payout: schema.payout, partnerName: schema.partner.name, projectName: schema.project.name, proofName: schema.file.filename })
    .from(schema.payout)
    .innerJoin(schema.partner, eq(schema.payout.partnerId, schema.partner.id))
    .leftJoin(schema.project, eq(schema.payout.projectId, schema.project.id))
    .leftJoin(schema.file, eq(schema.payout.proofId, schema.file.id))
    .where(
      and(
        eq(schema.payout.workspaceId, workspaceId),
        f.partnerId ? eq(schema.payout.partnerId, f.partnerId) : undefined,
        f.projectId ? eq(schema.payout.projectId, f.projectId) : undefined,
      ),
    )
    .orderBy(desc(schema.payout.paidAt), desc(schema.payout.createdAt));
  return rows.map((r) => ({ ...r.payout, partnerName: r.partnerName, projectName: r.projectName, proofName: r.proofName }));
}

export type PayoutInput = {
  partnerId: string;
  projectId: string;
  period: MonthKey | null;
  amount: bigint;
  paidAt: Day;
  method: string | null;
  note: string | null;
  proofId: string | null;
};

export async function recordPayout(workspace: Workspace, actorUserId: string | null, input: PayoutInput): Promise<Payout> {
  if (input.amount <= 0n) throw new PayoutError("amount");
  if (input.period !== null) parseMonth(input.period);
  const [link] = await db
    .select({ id: schema.projectPartner.id })
    .from(schema.projectPartner)
    .where(and(eq(schema.projectPartner.workspaceId, workspace.id), eq(schema.projectPartner.projectId, input.projectId), eq(schema.projectPartner.partnerId, input.partnerId)))
    .limit(1);
  if (!link) throw new PayoutError("partner");
  const [row] = await db
    .insert(schema.payout)
    .values({
      workspaceId: workspace.id,
      partnerId: input.partnerId,
      projectId: input.projectId,
      period: input.period,
      amount: input.amount,
      currency: workspace.baseCurrency,
      paidAt: isoDay(input.paidAt),
      method: input.method?.trim() || null,
      note: input.note?.trim() || null,
      proofId: input.proofId,
      createdBy: actorUserId,
    })
    .returning();
  if (!row) throw new PayoutError("insert");
  await audit(workspace.id, actorUserId, "payout.record", `payout:${row.id}`, {
    after: { partnerId: row.partnerId, projectId: row.projectId, period: row.period, amount: row.amount, paidAt: row.paidAt, method: row.method },
  });
  return row;
}
