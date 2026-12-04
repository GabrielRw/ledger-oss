"use server";

import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { getSession } from "@/lib/auth";
import { validateWorkspaceInput, type WorkspaceFormState } from "@/lib/workspace-input";

/** UF-01: name workspace → base currency, timezone → empty workspace. */
export async function createWorkspace(_prev: WorkspaceFormState, form: FormData): Promise<WorkspaceFormState> {
  const session = await getSession();
  if (!session) redirect("/sign-in");

  const { values, invalid } = validateWorkspaceInput(form);
  if (Object.keys(invalid).length > 0) return { invalid };

  await db.transaction(async (tx) => {
    const [ws] = await tx
      .insert(schema.workspace)
      .values({ name: values.name, baseCurrency: values.currency, timezone: values.timezone })
      .returning({ id: schema.workspace.id });
    if (!ws) throw new Error("Workspace was not created.");
    await tx.insert(schema.membership).values({ userId: session.user.id, workspaceId: ws.id, role: "owner" });
  });

  redirect("/");
}
