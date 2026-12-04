"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireCurrent } from "@/lib/current";

export type PasskeyState = { removed?: true; error?: "invalid" };

/** Settings → Security: one of your own passkeys stops working. */
export async function removePasskeyAction(_prev: PasskeyState, form: FormData): Promise<PasskeyState> {
  const { session } = await requireCurrent();
  const id = String(form.get("id") ?? "");
  if (!id || id.length > 200) return { error: "invalid" };
  await db.delete(schema.passkey).where(and(eq(schema.passkey.id, id), eq(schema.passkey.userId, session.user.id)));
  revalidatePath("/settings/security");
  return { removed: true };
}
