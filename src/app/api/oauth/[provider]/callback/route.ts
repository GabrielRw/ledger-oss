import type { NextRequest } from "next/server";
import { connectionsOf } from "@/integrations/oauth/callback";
import { getSession } from "@/lib/auth";

export const maxDuration = 60;

/** The provider sends the owner back here with a code (or an error); the sign-in finishes and Sources shows the result. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (provider !== "stripe" && provider !== "revenuecat") return new Response(null, { status: 404 });
  const session = await getSession();
  const back = (path: string) => new Response(null, { status: 303, headers: { location: new URL(path, req.url).toString(), "cache-control": "no-store" } });
  if (!session) return back("/sign-in");
  const q = req.nextUrl.searchParams;
  return back(await connectionsOf(provider, session.user.id, { code: q.get("code"), state: q.get("state"), error: q.get("error") }));
}
