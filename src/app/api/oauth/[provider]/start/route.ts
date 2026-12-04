import type { NextRequest } from "next/server";
import { beginOAuth } from "@/integrations/oauth/grants";
import { oauthConfigured, type OAuthProvider } from "@/integrations/oauth/providers";
import { getSession } from "@/lib/auth";
import { getCurrentWorkspace } from "@/lib/workspace";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Connect Stripe / Connect RevenueCat (UF-02, UF-04), and Reconnect with `?connection=`: off to the provider's consent. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (provider !== "stripe" && provider !== "revenuecat") return new Response(null, { status: 404 });
  if (!oauthConfigured(provider)) return new Response(null, { status: 404 });
  const session = await getSession();
  if (!session) return Response.redirect(new URL("/sign-in", req.url), 303);
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace || workspace.role !== "owner") return new Response(null, { status: 403 });
  const connection = req.nextUrl.searchParams.get("connection");
  const url = await beginOAuth(workspace.id, session.user.id, provider as OAuthProvider, connection && UUID.test(connection) ? connection : null);
  return new Response(null, { status: 303, headers: { location: url, "cache-control": "no-store" } });
}
