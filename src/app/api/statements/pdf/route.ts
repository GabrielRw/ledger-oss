import type { NextRequest } from "next/server";
import { accessFor } from "@/lib/access";
import { getSession } from "@/lib/auth";
import { getCurrentWorkspace } from "@/lib/workspace";
import { buildStatement } from "@/statements/build";
import { monthTitle } from "@/statements/month";
import { statementPdf } from "@/statements/pdf";
import { pdfResponse } from "@/statements/response";
import type { Locale } from "@/lib/format";
import { inLocale } from "@/lib/locale.server";

/** A partner's statement for a month as PDF, for members of the workspace. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace) return new Response(null, { status: 404 });
  // Its words in the workspace's language: there's no render here to carry it.
  return inLocale(workspace.locale, async () => {
    const partner = req.nextUrl.searchParams.get("partner") ?? "";
    const month = req.nextUrl.searchParams.get("month") ?? "";
    if (!/^[0-9a-f-]{36}$/.test(partner) || !/^\d{4}-\d{2}$/.test(month)) return new Response(null, { status: 400 });
    // A partner reads only their own statements.
    if (workspace.role === "cofounder" && (await accessFor(workspace.id, session.user.id, workspace.role)).partnerId !== partner) return new Response(null, { status: 404 });
    const data = await buildStatement(workspace, partner, month);
    if (!data) return new Response(null, { status: 404 });
    return pdfResponse(statementPdf(data), `${data.partner.name} ${monthTitle(month, workspace.locale as Locale)}.pdf`);
  });
}
