"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { connectRevenueCatProjects } from "@/integrations/oauth/connect";
import { getGrant } from "@/integrations/oauth/grants";
import { mapSource } from "@/ingest/sources";
import { connectRevenueCatWithKey, connectStripeWithKey, disconnect, reconnectWithKey, setAppleSmallBusinessSince, setStripeWebhookSecret } from "@/integrations/connections";
import { requireCurrent } from "@/lib/current";
import { isElevated, sendReauthLink } from "@/lib/reauth";

export type ScopeLine = { resource: string; ok: boolean };

export type ConnectState = {
  saved?: true;
  error?: "invalid_key" | "missing_scopes" | "unreachable" | "forbidden" | "invalid";
  scopes?: ScopeLine[];
  connectionIds?: string[];
  webhookCreated?: boolean;
  /** Disconnect asked for the re-auth step first. */
  linkSent?: true;
};

async function ownerOnly() {
  const current = await requireCurrent();
  if (current.workspace.role !== "owner") throw new Error("forbidden");
  return current;
}

/** UF-03 / UF-05: Use a key → paste → scopes checked → Save. */
export async function connectWithKey(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  let current;
  try {
    current = await ownerOnly();
  } catch {
    return { error: "forbidden" };
  }
  const provider = String(form.get("provider") ?? "");
  const key = String(form.get("key") ?? "").trim();
  if (!key || (provider !== "stripe" && provider !== "revenuecat")) return { error: "invalid" };

  const result =
    provider === "stripe"
      ? await connectStripeWithKey(current.workspace.id, current.session.user.id, key)
      : await connectRevenueCatWithKey(current.workspace.id, current.session.user.id, key);
  revalidatePath("/settings/sources");
  revalidatePath("/revenue", "layout");
  revalidatePath("/projects");
  if (!result.ok) return { error: result.reason, scopes: result.scopes };
  return {
    saved: true,
    connectionIds: result.connectionIds,
    scopes: "check" in result && result.check && "scopes" in result.check ? result.check.scopes : undefined,
    webhookCreated: "webhookCreated" in result ? result.webhookCreated : undefined,
  };
}

/** UF-08: Reconnect with a new key. */
export async function reconnect(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  let current;
  try {
    current = await ownerOnly();
  } catch {
    return { error: "forbidden" };
  }
  const connectionId = String(form.get("connectionId") ?? "");
  const key = String(form.get("key") ?? "").trim();
  if (!key || !/^[0-9a-f-]{36}$/.test(connectionId)) return { error: "invalid" };
  const result = await reconnectWithKey(connectionId, current.workspace.id, current.session.user.id, key);
  revalidatePath("/settings/sources");
  if (!result.ok) return { error: result.reason, scopes: result.scopes };
  return { saved: true, connectionIds: result.connectionIds };
}

/** UF-08: Disconnect, history kept. */
export async function disconnectConnection(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  let current;
  try {
    current = await ownerOnly();
  } catch {
    return { error: "forbidden" };
  }
  const connectionId = String(form.get("connectionId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(connectionId)) return { error: "invalid" };
  // UF-08: Disconnect → confirm with re-auth (a link by email, or a passkey).
  if (!(await isElevated(current.session))) {
    await sendReauthLink(current.session, `/settings/sources?connection=${connectionId}&disconnect=1`);
    return { linkSent: true };
  }
  await disconnect(connectionId, current.workspace.id, current.session.user.id);
  revalidatePath("/settings/sources");
  revalidatePath("/revenue", "layout");
  return { saved: true, connectionIds: [connectionId] };
}

/** PRJ-3: map an account, app or product to a project (or none). */
export async function mapSourceToProject(form: FormData): Promise<void> {
  const current = await ownerOnly();
  const sourceId = String(form.get("sourceId") ?? "");
  const projectId = String(form.get("projectId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(sourceId)) return;
  await mapSource(sourceId, /^[0-9a-f-]{36}$/.test(projectId) ? projectId : null, current.workspace.id);
  revalidatePath("/settings/sources");
  revalidatePath("/revenue", "layout");
  revalidatePath("/projects", "layout");
}

/** A dashboard-created Stripe endpoint's signing secret (whsec_…). */
export async function saveStripeWebhookSecret(form: FormData): Promise<void> {
  const current = await ownerOnly();
  const connectionId = String(form.get("connectionId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(connectionId)) return;
  await setStripeWebhookSecret(connectionId, current.workspace.id, String(form.get("secret") ?? ""));
  revalidatePath("/settings/sources");
}

/** RevenueCat: Apple's Small Business Program since (YYYY-MM-DD), or empty to turn it off. */
export async function saveAppleSmallBusiness(form: FormData): Promise<void> {
  const current = await ownerOnly();
  const connectionId = String(form.get("connectionId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(connectionId)) return;
  const since = String(form.get("since") ?? "").trim();
  if (since !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(since)) return;
  await setAppleSmallBusinessSince(connectionId, current.workspace.id, since || null);
  revalidatePath("/settings/sources");
  revalidatePath("/", "layout");
}

export type PickState = { error?: "none" | "grant" | "forbidden" | "missing_scopes" | "invalid_key" | "unreachable" };

/** UF-04: the projects picked from a RevenueCat consent become connections. */
export async function pickProjects(_prev: PickState, form: FormData): Promise<PickState> {
  let current;
  try {
    current = await ownerOnly();
  } catch {
    return { error: "forbidden" };
  }
  const grant = await getGrant(String(form.get("grantId") ?? ""), current.workspace.id);
  if (!grant || grant.provider !== "revenuecat") return { error: "grant" };
  const ids = form.getAll("project").map(String).filter((id) => id.length > 0 && id.length < 100);
  const result = await connectRevenueCatProjects(current.workspace.id, current.session.user.id, grant, ids);
  if (!result.ok) return { error: result.reason };
  revalidatePath("/settings/sources");
  revalidatePath("/revenue", "layout");
  revalidatePath("/projects");
  redirect(`/settings/sources?connection=${result.connectionIds[0]}&connected=1`);
}
