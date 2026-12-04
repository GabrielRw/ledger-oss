import type { NextRequest } from "next/server";
import { EXPORTS, exportCsv, type ExportKind } from "@/exports/build";
import { getSession } from "@/lib/auth";
import { parseIsoDay } from "@/lib/calendar";
import { getCurrentWorkspace } from "@/lib/workspace";
import { inLocale } from "@/lib/locale.server";

/** Reports → Export (UF-31): one CSV per kind for a date range, owner and accountant only. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace || workspace.role === "cofounder") return new Response(null, { status: 404 });
  // Its words in the workspace's language: there's no render here to carry it.
  return inLocale(workspace.locale, async () => {
    const { kind } = await params;
    if (!(EXPORTS as readonly string[]).includes(kind)) return new Response(null, { status: 404 });
    const from = parseIsoDay(req.nextUrl.searchParams.get("from"));
    const to = parseIsoDay(req.nextUrl.searchParams.get("to"));
    if (from === null || to === null || from > to) return new Response(null, { status: 400 });
    const csv = await exportCsv(workspace, kind as ExportKind, from, to);
    const name = `ledger-${kind}-${req.nextUrl.searchParams.get("from")}-${req.nextUrl.searchParams.get("to")}.csv`;
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${name}"`,
        "cache-control": "private, no-store",
      },
    });
  });
}
