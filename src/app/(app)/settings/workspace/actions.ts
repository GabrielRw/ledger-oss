"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { parseIsoDay } from "@/lib/calendar";
import { workspaceLocks } from "@/lib/basis-switch";
import { LOCALES, type Locale } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { validateWorkspaceInput, type WorkspaceFormState } from "@/lib/workspace-input";
import { ACTIVITIES, type Activity } from "@/micro/rates";
import { confirmRates, MicroError, saveMicroSettings } from "@/micro/store";

/** Settings → Workspace → Save. Owner only. */
export async function updateWorkspace(_prev: WorkspaceFormState, form: FormData): Promise<WorkspaceFormState> {
  const { workspace } = await requireCurrent();
  if (workspace.role !== "owner") throw new Error("Only the owner can change the workspace.");

  // PLT-6: a locked field isn't sent (its select is disabled), and keeps its value.
  const locks = await workspaceLocks(workspace.id);
  if (locks.currency) form.set("currency", workspace.baseCurrency);
  if (locks.timezone) form.set("timezone", workspace.timezone);
  const { values, invalid } = validateWorkspaceInput(form);
  if (Object.keys(invalid).length > 0) return { invalid };
  if (workspace.regime === "micro_fr" && values.currency !== "EUR") return { invalid: { currency: true } };

  await db
    .update(schema.workspace)
    .set({ name: values.name, baseCurrency: values.currency, timezone: values.timezone, updatedAt: new Date() })
    .where(eq(schema.workspace.id, workspace.id));

  revalidatePath("/", "layout");
  return { saved: true };
}

export type MicroFormState = { saved?: number; error?: "currency" | "acre" | "read_only" };

const text = (form: FormData, key: string, max = 40) => String(form.get(key) ?? "").slice(0, max);

/** UF-39: Status, Activity, Declaration, Versement libératoire, ACRE and the App Store amount; a company's Basis (PLT-6). */
export async function saveMicroAction(prev: MicroFormState, form: FormData): Promise<MicroFormState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const on = text(form, "regime") === "micro_fr";
  const activity = text(form, "activity") as Activity;
  const acre = form.get("acre") === "on";
  const acreUntil = acre ? parseIsoDay(text(form, "acreUntil", 10)) : null;
  if (acre && acreUntil === null) return { error: "acre" };
  try {
    await saveMicroSettings(workspace, session.user.id, {
      on,
      activity: ACTIVITIES.includes(activity) ? activity : workspace.activity,
      declareEvery: text(form, "declareEvery") === "quarter" ? "quarter" : "month",
      versementLiberatoire: form.get("versementLiberatoire") === "on",
      acreUntil,
      storeAmount: text(form, "storeAmount") === "price" ? "price" : "proceeds",
      basis: text(form, "basis") === "cash" ? "cash" : "earned",
    });
  } catch (e) {
    if (e instanceof MicroError && e.message === "currency") return { error: "currency" };
    throw e;
  }
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}

export type RatesState = { saved?: number; error?: string };

/** UF-44: every rate and threshold as checked on urssaf.fr, valid from the day given (January 1 by default). */
export async function confirmRatesAction(prev: RatesState, form: FormData): Promise<RatesState> {
  const { workspace, session } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "read_only" };
  const values: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("rate:") && typeof v === "string") values[k.slice(5)] = v.slice(0, 20);
  const from = parseIsoDay(text(form, "validFrom", 10));
  try {
    await confirmRates(workspace, session.user.id, values, new Date(), from);
  } catch (e) {
    if (e instanceof MicroError) return { error: e.message };
    throw e;
  }
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}

export type LanguageState = { saved?: number; error?: "invalid" };

/** Settings → Workspace → Language. Owner only: it is the workspace's, for everyone who reads it. */
export async function saveLanguageAction(prev: LanguageState, form: FormData): Promise<LanguageState> {
  const { workspace } = await requireCurrent();
  if (workspace.role !== "owner") return { error: "invalid" };
  const locale = String(form.get("locale") ?? "");
  if (!(LOCALES as readonly string[]).includes(locale)) return { error: "invalid" };
  await db
    .update(schema.workspace)
    .set({ locale: locale as Locale, updatedAt: new Date() })
    .where(eq(schema.workspace.id, workspace.id));
  revalidatePath("/", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}
