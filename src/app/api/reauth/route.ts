import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { redeemReauthLink } from "@/lib/reauth";

/** Step-up link: confirms the owner in this browser, then goes back to where they were. */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/sign-in", env.appUrl));
  const back = await redeemReauthLink(session, req.nextUrl.searchParams.get("token") ?? "");
  return NextResponse.redirect(new URL(back ?? "/", env.appUrl));
}
