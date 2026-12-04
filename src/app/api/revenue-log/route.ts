import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { getCurrentWorkspace } from "@/lib/workspace";
import { revenueLog } from "@/micro/revenue-log";
import { revenueLogCsv, revenueLogPdf } from "@/micro/revenue-log-files";
import { inLocale } from "@/lib/locale.server";

/** Reports → Revenue log → CSV or PDF (UF-43): the year's livre des recettes. Owner and accountant. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace || workspace.role === "cofounder" || workspace.regime !== "micro_fr") return new Response(null, { status: 404 });
  // Its words in the workspace's language: there's no render here to carry it.
  return inLocale(workspace.locale, async () => {
    const year = Number(req.nextUrl.searchParams.get("year"));
    const format = req.nextUrl.searchParams.get("format");
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || (format !== "csv" && format !== "pdf")) return new Response(null, { status: 400 });
    const receipts = await revenueLog(workspace, year);
    const name = `ledger-revenue-log-${year}.${format}`;
    const headers = { "content-disposition": `attachment; filename="${name}"`, "cache-control": "private, no-store" };
    if (format === "csv") return new Response(revenueLogCsv(workspace, receipts), { headers: { ...headers, "content-type": "text/csv; charset=utf-8" } });
    return new Response(Buffer.from(revenueLogPdf(workspace, year, receipts)), { headers: { ...headers, "content-type": "application/pdf" } });
  });
}
