import { sql, type SQL } from "drizzle-orm";
import { schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { isPaidLater, PAID_LATER } from "@/micro/apple";

/**
 * When an entry counts, and for how much (SPEC.md → Money logic, Basis):
 * earned by sale date, or cash by received date in micro-entreprise mode.
 */

/**
 * The instant an entry counts at: its date (earned, the default) or when the
 * money arrived (cash). An adjustment (UF-27) counts at the start of the open
 * month it was moved to instead.
 */
export function effectiveAt(workspace: Pick<Workspace, "revenueBasis" | "stripeReceived">): SQL {
  if (workspace.revenueBasis !== "cash") return sql`coalesce(${schema.entry.countsAt}, ${schema.entry.occurredAt})`;
  // Cash (micro mode): store sales count when the store pays (null until Mark received, so they
  // don't count yet); Stripe sales on the charge date, or when the payout lands if chosen.
  const later = sql.raw(PAID_LATER.map((s) => `'${s}'`).join(", "));
  const stripe = workspace.stripeReceived === "payout" ? sql`coalesce(${schema.entry.receivedAt}, ${schema.entry.occurredAt})` : sql`${schema.entry.occurredAt}`;
  return sql`coalesce(${schema.entry.countsAt}, case when ${schema.entry.store} in (${later}) then ${schema.entry.receivedAt} else ${stripe} end)`;
}

/**
 * What the dashboard counts by (Home and project cards): sale date in micro
 * mode, contributions estimated on those sales. Micro workspaces count by sale
 * date anyway; this keeps the cards so for one that still counts by received
 * (it closed months before splits moved to sale date).
 */
export function dashboardBasis<T extends Pick<Workspace, "regime" | "revenueBasis">>(workspace: T): T {
  return workspace.regime === "micro_fr" ? { ...workspace, revenueBasis: "earned" } : workspace;
}

/**
 * What URSSAF sees: revenue by the day it was received. Declarations, the
 * revenue cap and VAT threshold and the revenue log use it, whatever the
 * workspace counts its splits and cards by.
 */
export function receivedBasis<T extends Pick<Workspace, "revenueBasis">>(workspace: T): T {
  return { ...workspace, revenueBasis: "cash" };
}

/** Store payments are tracked (Revenue → Expected, Mark received): micro mode, or a company counting by payout. */
export function tracksReceipts(workspace: Pick<Workspace, "regime" | "revenueBasis">): boolean {
  return workspace.regime === "micro_fr" || workspace.revenueBasis === "cash";
}

/** What an entry adds to revenue received (micro mode): the store's proceeds or the customer price, Stripe's charge. */
export function receivedAmount(workspace: Pick<Workspace, "storeAmount">): SQL {
  const later = sql.raw(PAID_LATER.map((s) => `'${s}'`).join(", "));
  const store = workspace.storeAmount === "price" ? schema.entry.grossBase : schema.entry.netBase;
  return sql`case when ${schema.entry.store} in (${later}) then ${store} else ${schema.entry.grossBase} end`;
}

/** effectiveAt in TypeScript, for one entry: when it counts, or null while a store hasn't paid it (micro mode). */
export function countsAtOf(
  workspace: Pick<Workspace, "revenueBasis" | "stripeReceived">,
  e: { store: string | null; occurredAt: Date; receivedAt: Date | null; countsAt: Date | null },
): Date | null {
  if (e.countsAt) return e.countsAt;
  if (workspace.revenueBasis !== "cash") return e.occurredAt;
  if (isPaidLater(e.store)) return e.receivedAt;
  return workspace.stripeReceived === "payout" ? (e.receivedAt ?? e.occurredAt) : e.occurredAt;
}
