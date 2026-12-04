import { and, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Connection, Workspace } from "@/db/schema";
import { addMonths, type MonthKey } from "@/engine";
import { dayIn, ymd } from "@/lib/calendar";
import { copy } from "@/lib/copy";
import { env } from "@/lib/env";
import { formatMoney, type Locale } from "@/lib/format";
import { inLocale } from "@/lib/locale.server";
import { sendMail } from "@/lib/mail";
import { dueItems } from "@/payouts/due";
import { listPayouts } from "@/payouts/store";
import { closeChecks, monthStatuses, passes } from "@/split/close";
import { currentMonth, runProjects } from "@/split/run";
import { monthShort } from "@/statements/month";

/**
 * UF-37 Notifications (PLT-4): a sync error, a month ready to close, payouts
 * due. The owner gets each by email once, with the link that fixes it; in
 * the app, the first two show as banners until fixed (NoticeBanners) and
 * what's owed is Home's Owed rail. `workspace.alerts_sent` remembers what
 * went, beside the micro-entreprise alerts.
 */

export type Notice = { key: string; subject: string; text: string };

/** Late events land in the first days of a month; "ready to close" waits until they have. */
const CLOSE_AFTER_DAYS = 2;
/** Payouts due by email for months closed this recently, so turning this on doesn't mail every old month. */
const PAYOUT_WINDOW_MS = 7 * 24 * 3_600_000;

const link = (path: string) => `${env.appUrl.replace(/\/$/, "")}${path}`;

/** Connections that stopped on their own (a key rejected, consent gone, a sync failing), not ones the owner disconnected. */
export async function brokenConnections(workspaceId: string): Promise<Pick<Connection, "id" | "provider" | "label" | "status" | "lastSyncedAt">[]> {
  return db
    .select({ id: schema.connection.id, provider: schema.connection.provider, label: schema.connection.label, status: schema.connection.status, lastSyncedAt: schema.connection.lastSyncedAt })
    .from(schema.connection)
    .where(and(eq(schema.connection.workspaceId, workspaceId), inArray(schema.connection.status, ["error", "expired"]), isNotNull(schema.connection.statusMessage)))
    .orderBy(schema.connection.label);
}

/** "Habit Apps · RevenueCat disconnected" and its fix (Reconnect), or "· Sync failed" (Retry). */
export function syncNotice(c: Pick<Connection, "provider" | "label" | "status">): { text: string; action: string } {
  if (c.status === "expired") return { text: `${c.label} · ${c.provider === "stripe" ? copy.toasts.stripeDisconnected : copy.toasts.revenueCatDisconnected}`, action: copy.toasts.reconnect };
  return { text: `${c.label} · ${copy.toasts.syncFailed}`, action: copy.toasts.retry };
}

export function lastMonthOf(workspace: Pick<Workspace, "timezone">, now = new Date()): MonthKey {
  return addMonths(currentMonth(workspace, now), -1);
}

/** Last month, still open, every check passing, once its first days are over: worth a Close. */
export async function readyToClose(workspace: Workspace, now = new Date()): Promise<MonthKey | null> {
  if (ymd(dayIn(now, workspace.timezone)).d <= CLOSE_AFTER_DAYS) return null;
  const last = lastMonthOf(workspace, now);
  if ((await monthStatuses(workspace)).get(last)?.status === "closed") return null;
  const { months, checks } = await closeChecks(workspace, last, now);
  return months.length > 0 && checks.every(passes) ? last : null;
}

/** What to tell the owner now. Keys say what each is about, so each goes once; what went already isn't worked out again. */
export async function noticesFor(workspace: Workspace, now = new Date(), sent: ReadonlySet<string> = new Set()): Promise<Notice[]> {
  const locale = workspace.locale as Locale;
  const out: Notice[] = [];

  for (const c of await brokenConnections(workspace.id)) {
    const { text, action } = syncNotice(c);
    // One per breakdown: the key moves on once the connection syncs again.
    out.push({ key: `sync:${c.id}:${c.lastSyncedAt?.toISOString() ?? "never"}`, subject: `${text} · ${action}`, text: `${text}\n\n${action}: ${link(`/settings/sources?connection=${c.id}`)}` });
  }

  const ready = sent.has(`close:${lastMonthOf(workspace, now)}`) ? null : await readyToClose(workspace, now);
  if (ready) {
    const line = `${monthShort(ready, locale)} · ${copy.reports.close}`;
    out.push({ key: `close:${ready}`, subject: line, text: `${line}\n\n${link(`/reports?month=${ready}`)}` });
  }

  const closedLately = await db
    .select({ month: schema.monthClose.month })
    .from(schema.monthClose)
    .where(and(eq(schema.monthClose.workspaceId, workspace.id), eq(schema.monthClose.status, "closed"), gte(schema.monthClose.closedAt, new Date(now.getTime() - PAYOUT_WINDOW_MS))));
  const months = new Set(closedLately.map((r) => r.month).filter((m) => !sent.has(`payout:${m}`)));
  if (months.size > 0) {
    const projects = await db.select().from(schema.project).where(eq(schema.project.workspaceId, workspace.id));
    const [runs, payouts] = await Promise.all([runProjects(workspace, projects, currentMonth(workspace, now), now), listPayouts(workspace.id)]);
    const due = dueItems(runs, payouts).filter((i) => i.status !== "paid" && months.has(i.month));
    for (const month of [...new Set(due.map((i) => i.month))].sort()) {
      const items = due.filter((i) => i.month === month);
      const line = `${copy.payouts.due} · ${monthShort(month, locale)}`;
      const rows = items.map((i) => `${i.partnerName} · ${i.projectName} · ${formatMoney(i.remaining, workspace.baseCurrency, locale)}`);
      out.push({ key: `payout:${month}`, subject: line, text: `${line}\n${rows.join("\n")}\n\n${copy.payouts.record}: ${link("/payouts")}` });
    }
  }
  return out;
}

async function ownerEmails(workspaceId: string): Promise<string[]> {
  const rows = await db
    .select({ email: schema.user.email })
    .from(schema.membership)
    .innerJoin(schema.user, eq(schema.membership.userId, schema.user.id))
    .where(and(eq(schema.membership.workspaceId, workspaceId), eq(schema.membership.role, "owner")));
  return rows.map((r) => r.email);
}

/** Emails what's new for one workspace and remembers it. Returns the keys sent. */
export async function sendNotices(workspace: Workspace, now = new Date()): Promise<string[]> {
  // Jobs have no render to carry a language: the workspace's, explicitly.
  return inLocale(workspace.locale, () => sendNoticesNow(workspace, now));
}

async function sendNoticesNow(workspace: Workspace, now: Date): Promise<string[]> {
  const sent = new Set(workspace.alertsSent);
  const fresh = (await noticesFor(workspace, now, sent)).filter((n) => !sent.has(n.key));
  if (fresh.length === 0) return [];
  const to = await ownerEmails(workspace.id);
  for (const n of fresh) for (const address of to) await sendMail({ to: address, subject: `${n.subject} · ${workspace.name}`, text: n.text });
  // Appended in one statement, so the micro alerts writing the same list never lose a key.
  await db
    .update(schema.workspace)
    .set({ alertsSent: sql`${schema.workspace.alertsSent} || ${JSON.stringify(fresh.map((n) => n.key))}::jsonb`, updatedAt: new Date() })
    .where(eq(schema.workspace.id, workspace.id));
  return fresh.map((n) => n.key);
}

/** The hourly job: every workspace. */
export async function runNotices(now = new Date()): Promise<number> {
  const workspaces = await db.select().from(schema.workspace);
  let sent = 0;
  for (const w of workspaces) {
    try {
      sent += (await sendNotices(w, now)).length;
    } catch (e) {
      console.error("[notify] failed:", w.id, e instanceof Error ? e.message : e);
    }
  }
  return sent;
}
