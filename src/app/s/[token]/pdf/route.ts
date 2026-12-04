import type { Locale } from "@/lib/format";
import { buildStatement } from "@/statements/build";
import { openStatementLink } from "@/statements/links";
import { monthTitle } from "@/statements/month";
import { statementPdf } from "@/statements/pdf";
import { pdfResponse } from "@/statements/response";

/** The statement link's PDF. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const link = await openStatementLink(token);
  if (!link) return new Response(null, { status: 404 });
  const data = await buildStatement(link.workspace, link.link.partnerId, link.link.month);
  if (!data) return new Response(null, { status: 404 });
  return pdfResponse(statementPdf(data), `${data.partner.name} ${monthTitle(link.link.month, link.workspace.locale as Locale)}.pdf`);
}
