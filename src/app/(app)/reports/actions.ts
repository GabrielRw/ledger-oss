"use server";

import { revalidatePath } from "next/cache";
import { parseMonth, type MonthKey } from "@/engine";
import { requireCurrent } from "@/lib/current";
import { isElevated, sendReauthLink } from "@/lib/reauth";
import { closeThrough, reopenFrom, type MonthCheck } from "@/split/close";
import { statementLink } from "@/statements/links";

/** Reports (UF-26, UF-28, UF-30). Close and Reopen are the owner's; Reopen asks for a fresh sign-in first. */

export type CloseState = { closed?: MonthKey[]; error?: "current" | "nothing" | "checks" | "read_only" | "invalid"; checks?: MonthCheck[] };

function monthOf(form: FormData): MonthKey | null {
  const m = String(form.get("month") ?? "");
  try {
    parseMonth(m);
    return m;
  } catch {
    return null;
  }
}

export async function closeMonthAction(_prev: CloseState, form: FormData): Promise<CloseState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const month = monthOf(form);
  if (!month) return { error: "invalid" };
  const outcome = await closeThrough(workspace, session.user.id, month);
  revalidatePath("/", "layout");
  if ("closed" in outcome) return { closed: outcome.closed };
  return { error: outcome.refused, ...(outcome.checks ? { checks: outcome.checks } : {}) };
}

export type ReopenState = { reopened?: MonthKey[]; linkSent?: true; error?: "read_only" | "invalid" };

/** UF-28: Reopen → a fresh sign-in (a link by email, ten minutes) → this month and every closed one after it reopen. */
export async function reopenMonthAction(_prev: ReopenState, form: FormData): Promise<ReopenState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const month = monthOf(form);
  if (!month) return { error: "invalid" };
  if (!(await isElevated(session))) {
    await sendReauthLink(session, `/reports?month=${month}&reopen=1`);
    return { linkSent: true };
  }
  const reopened = await reopenFrom(workspace, session.user.id, month);
  revalidatePath("/", "layout");
  return { reopened };
}

/** UF-30: Copy link → the partner's read-only statement page for the month. */
export async function statementLinkAction(partnerId: string, month: MonthKey): Promise<string | null> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner" || !/^[0-9a-f-]{36}$/.test(partnerId)) return null;
  try {
    parseMonth(month);
  } catch {
    return null;
  }
  return statementLink(workspace, session.user.id, partnerId, month);
}
