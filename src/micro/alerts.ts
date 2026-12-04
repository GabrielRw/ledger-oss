import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { Rational } from "@/engine";
import { addDays, noonUtc, type Day } from "@/lib/calendar";
import { copy, proposed } from "@/lib/copy";
import { env } from "@/lib/env";
import { formatDate, formatMoney, formatMoneyWhole, formatPercent, type Locale } from "@/lib/format";
import { sendMail } from "@/lib/mail";
import { microStatus, type Threshold } from "./status";
import { isMicro, loadMicro } from "./store";
import { inLocale } from "@/lib/locale.server";

/**
 * UF-41 and UF-42 by email: a threshold passing 80% and 100% of the year's
 * revenue cap or VAT threshold, and the declaration due in 7 days. Each goes
 * once; `workspace.alerts_sent` remembers what went.
 */

/** "84%": floored, so 79.9% never reads as 80%. */
export function percentOf(ratio: Rational, locale: Locale): string {
  return formatPercent(Number(ratio.mul(Rational.of(100)).floor()), locale);
}

export function thresholdTitle(kind: Threshold["kind"]): string {
  return kind === "revenue_cap" ? copy.micro.revenueCap : copy.micro.vatThreshold;
}

export function thresholdCaption(t: Pick<Threshold, "ratio" | "limit">, currency: string, locale: Locale): string {
  return proposed.capOf(percentOf(t.ratio, locale), formatMoneyWhole(t.limit, currency, locale));
}

export function dueCaption(dueOn: Day, locale: Locale, now = new Date()): string {
  return copy.micro.due(formatDate(noonUtc(dueOn), { locale, timeZone: "UTC", now }));
}

async function ownerEmails(workspaceId: string): Promise<string[]> {
  const rows = await db
    .select({ email: schema.user.email })
    .from(schema.membership)
    .innerJoin(schema.user, eq(schema.membership.userId, schema.user.id))
    .where(and(eq(schema.membership.workspaceId, workspaceId), eq(schema.membership.role, "owner")));
  return rows.map((r) => r.email);
}

/** Sends what's due for one workspace and records it. Returns the keys sent. */
export async function checkMicroAlerts(workspace: Workspace, now = new Date()): Promise<string[]> {
  // Jobs and actions have no render to carry a language: the workspace's, explicitly.
  return inLocale(workspace.locale, () => checkMicroAlertsNow(workspace, now));
}

async function checkMicroAlertsNow(workspace: Workspace, now: Date): Promise<string[]> {
  if (!isMicro(workspace)) return [];
  const micro = await loadMicro(workspace);
  const status = await microStatus(workspace, micro, now);
  const locale = workspace.locale as Locale;
  const sent = new Set(workspace.alertsSent);
  const mails: { subject: string; text: string }[] = [];
  const keys: string[] = [];

  for (const t of status.thresholds) {
    const steps = ([80n, 100n] as const).filter((step) => t.used * 100n >= t.limit * step);
    const fresh = steps.filter((step) => !sent.has(`${status.year}:${t.kind}:${step}`));
    if (fresh.length === 0) continue;
    for (const step of fresh) keys.push(`${status.year}:${t.kind}:${step}`);
    const line = `${thresholdTitle(t.kind)} · ${thresholdCaption(t, workspace.baseCurrency, locale)}`;
    mails.push({ subject: line, text: `${line}\n${formatMoney(t.used, workspace.baseCurrency, locale)}\n\n${env.appUrl}/` });
  }

  const p = status.toDeclare;
  if (p && p.declaration === null && p.period.end < status.today && status.today >= addDays(p.period.dueOn, -7)) {
    const key = `${p.period.key}:reminder`;
    if (!sent.has(key)) {
      keys.push(key);
      const line = `${copy.micro.toDeclare} · ${dueCaption(p.period.dueOn, locale, now)}`;
      mails.push({ subject: line, text: `${line}\n${formatMoney(p.contributions, workspace.baseCurrency, locale)}\n\n${env.appUrl}/reports/declarations?period=${p.period.key}` });
    }
  }
  if (keys.length === 0) return [];

  const to = await ownerEmails(workspace.id);
  for (const mail of mails) for (const address of to) await sendMail({ to: address, ...mail });
  await db
    .update(schema.workspace)
    .set({ alertsSent: [...sent, ...keys], updatedAt: new Date() })
    .where(eq(schema.workspace.id, workspace.id));
  return keys;
}

/** The hourly job: every micro-entreprise workspace. */
export async function runMicroAlerts(now = new Date()): Promise<number> {
  const workspaces = await db.select().from(schema.workspace).where(eq(schema.workspace.regime, "micro_fr"));
  let sent = 0;
  for (const w of workspaces) {
    try {
      sent += (await checkMicroAlerts(w, now)).length;
    } catch (e) {
      console.error("[micro] alerts failed:", e instanceof Error ? e.message : e);
    }
  }
  return sent;
}
