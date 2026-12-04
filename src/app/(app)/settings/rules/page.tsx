import type { Metadata } from "next";
import { APP_NAME, copy } from "@/lib/copy";
import { requireCurrent } from "@/lib/current";
import { PageHeader } from "@/ui/Page";
import { requestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.settings.rules} · ${APP_NAME}` };
}

/** Settings → Rules. Workspace-wide rules (shared-cost default, EXP-2) arrive in Milestone 4. */
export default async function RulesSettingsPage() {
  await requireCurrent();
  return <PageHeader title={copy.settings.rules} />;
}
