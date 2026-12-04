import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { allocateExactly, Rational } from "@/engine";
import { audit } from "@/lib/audit";
import { dayIn, isoDay, parseIsoDay, startOfDay, type Day } from "@/lib/calendar";
import { loadLocks } from "@/split/locks";
import { nextStoreMonth, PAID_LATER, storeMonthOf, type StoreMonth } from "./apple";

/**
 * Store payments (UF-40). In micro mode an App Store sale counts when Apple
 * pays for its fiscal month. Until then the month's sales add up to an
 * expected payment; Mark received records the bank amount and day, the sales
 * count that day, and any gap with the estimate is posted as an adjustment.
 */

export class PaymentError extends Error {}

export type PaymentView = {
  store: string;
  month: StoreMonth;
  /** Proceeds of the sales and refunds in it, base currency. */
  expected: bigint;
  received: { on: Day; amount: bigint } | null;
  entryIds: string[];
};

const key = (store: string, period: string) => `${store}|${period}`;

/** Every store month with sales, newest first: received ones as recorded, the rest as expected. */
export async function storePayments(workspace: Workspace): Promise<PaymentView[]> {
  const [received, unpaid] = await Promise.all([
    db.select().from(schema.storePayment).where(eq(schema.storePayment.workspaceId, workspace.id)),
    db
      .select({ id: schema.entry.id, store: schema.entry.store, occurredAt: schema.entry.occurredAt, netBase: schema.entry.netBase })
      .from(schema.entry)
      // Entries pinned to a month (closed before micro mode, or moved there) already counted.
      .where(and(eq(schema.entry.workspaceId, workspace.id), inArray(schema.entry.store, [...PAID_LATER]), isNull(schema.entry.paymentId), isNull(schema.entry.countsAt))),
  ]);
  const out = new Map<string, PaymentView>();
  for (const p of received) {
    const start = parseIsoDay(p.periodStart) as Day;
    out.set(key(p.store, p.period), {
      store: p.store,
      month: { key: p.period, start, end: parseIsoDay(p.periodEnd) as Day, expectedOn: parseIsoDay(p.expectedOn) as Day },
      expected: p.expectedAmount,
      received: p.receivedOn && p.receivedAmount !== null ? { on: parseIsoDay(p.receivedOn) as Day, amount: p.receivedAmount } : null,
      entryIds: [],
    });
  }
  for (const e of unpaid) {
    if (!e.store) continue;
    // A sale whose month was already paid waits for the next payment.
    let month = storeMonthOf(e.store, dayIn(e.occurredAt, workspace.timezone));
    while (out.get(key(e.store, month.key))?.received) month = nextStoreMonth(e.store, month);
    const k = key(e.store, month.key);
    const v = out.get(k) ?? { store: e.store, month, expected: 0n, received: null, entryIds: [] };
    v.expected += e.netBase;
    v.entryIds.push(e.id);
    out.set(k, v);
  }
  return [...out.values()].sort((a, b) => b.month.end - a.month.end || a.store.localeCompare(b.store));
}

/** UF-40: Mark received → the bank amount and day. The month's sales count that day; the gap is an adjustment. */
export async function markReceived(workspace: Workspace, actorUserId: string | null, store: string, period: string, amount: bigint, on: Day): Promise<void> {
  if (amount < 0n) throw new PaymentError("amount");
  const locks = await loadLocks(workspace.id);
  if (locks.isClosed(isoDay(on).slice(0, 7))) throw new PaymentError("closed");
  const payment = (await storePayments(workspace)).find((p) => p.store === store && p.month.key === period);
  if (!payment || payment.received) throw new PaymentError("missing");

  const entries = payment.entryIds.length
    ? await db
        .select({ id: schema.entry.id, projectId: schema.entry.projectId, connectionId: schema.entry.connectionId, netBase: schema.entry.netBase })
        .from(schema.entry)
        .where(and(eq(schema.entry.workspaceId, workspace.id), inArray(schema.entry.id, payment.entryIds)))
    : [];
  if (entries.length === 0) throw new PaymentError("missing");
  // Noon in the workspace timezone on the bank day, so the day never shifts.
  const at = new Date(startOfDay(on, workspace.timezone).getTime() + 12 * 3_600_000);
  const gap = amount - payment.expected;

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(schema.storePayment)
      .values({
        workspaceId: workspace.id,
        store,
        period,
        periodStart: isoDay(payment.month.start),
        periodEnd: isoDay(payment.month.end),
        expectedOn: isoDay(payment.month.expectedOn),
        expectedAmount: payment.expected,
        receivedOn: isoDay(on),
        receivedAmount: amount,
        receivedBy: actorUserId,
      })
      .returning({ id: schema.storePayment.id });
    if (!row) throw new PaymentError("insert");
    await tx.update(schema.entry).set({ paymentId: row.id, receivedAt: at, updatedAt: new Date() }).where(inArray(schema.entry.id, entries.map((e) => e.id)));

    if (gap !== 0n) {
      // Split the gap across projects in proportion to what each expected, to the cent.
      const byProject = new Map<string, { expected: bigint; connectionId: string }>();
      for (const e of entries) {
        const k = e.projectId ?? "";
        const v = byProject.get(k) ?? { expected: 0n, connectionId: e.connectionId };
        v.expected += e.netBase;
        byProject.set(k, v);
      }
      const groups = [...byProject.entries()];
      const total = groups.reduce((s, [, v]) => s + (v.expected > 0n ? v.expected : 0n), 0n);
      const weights = groups.map(([, v]) => (total > 0n ? Rational.of(gap).mul(Rational.of(v.expected > 0n ? v.expected : 0n)).div(Rational.of(total)) : Rational.of(gap).div(Rational.of(groups.length))));
      const parts = allocateExactly(gap, weights);
      for (let i = 0; i < groups.length; i++) {
        const [projectId, v] = groups[i] as [string, { connectionId: string }];
        const part = parts[i] ?? 0n;
        if (part === 0n) continue;
        await tx.insert(schema.entry).values({
          workspaceId: workspace.id,
          connectionId: v.connectionId,
          projectId: projectId || null,
          externalId: `payment:${row.id}:${projectId || "none"}`,
          type: "adjustment",
          status: "succeeded",
          occurredAt: at,
          receivedAt: at,
          currency: workspace.baseCurrency,
          gross: part,
          net: part,
          grossBase: part,
          netBase: part,
          store,
          description: `${store === "PLAY_STORE" ? "Google Play" : "App Store"} · ${period}`,
          paymentId: row.id,
          raw: { expected: payment.expected.toString(), received: amount.toString() },
        });
      }
    }
  });
  await audit(workspace.id, actorUserId, "store_payment.received", `store_payment:${store}:${period}`, {
    after: { expected: payment.expected, received: amount, on: isoDay(on), gap },
  });
}
