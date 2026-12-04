import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { APP_NAME, copy, proposed } from "@/lib/copy";
import { CURRENCY_CHOICES, SUPPORTED_TIMEZONES, listWorkspaces } from "@/lib/workspace";
import { Centered } from "@/ui/Centered";
import { WorkspaceForm } from "@/ui/WorkspaceForm";
import { createWorkspace } from "./actions";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.workspace} · ${APP_NAME}` };
}

export default async function WorkspaceStep() {
  await requestLocale();
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const existing = await listWorkspaces(session.user.id);
  if (existing.length > 0) redirect("/");

  return (
    <Centered title={copy.settings.workspace}>
      <WorkspaceForm
        action={createWorkspace}
        currencies={CURRENCY_CHOICES}
        timezones={SUPPORTED_TIMEZONES}
        submitLabel={proposed.continue}
      />
    </Centered>
  );
}
