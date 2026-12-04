import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { APP_NAME, copy } from "@/lib/copy";
import { buildStatement } from "@/statements/build";
import { openStatementLink } from "@/statements/links";
import { StatementView } from "@/statements/StatementView";
import { requestLocale, setRequestLocale } from "@/lib/locale.server";

export async function generateMetadata(): Promise<Metadata> {
  await requestLocale();
  return { title: `${copy.lexicon.statement} · ${APP_NAME}`, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** A partner's statement link (UF-30): read-only, no sign-in, nothing else of the workspace. */
export default async function StatementLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await openStatementLink(token);
  // A shared statement reads in its workspace's language.
  if (link) setRequestLocale(link.workspace.locale);
  else await requestLocale();
  if (!link) notFound();
  const data = await buildStatement(link.workspace, link.link.partnerId, link.link.month);
  if (!data) notFound();
  return <StatementView data={data} pdfHref={`/s/${token}/pdf`} />;
}
