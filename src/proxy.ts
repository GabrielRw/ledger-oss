import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Cheap gate on the session cookie's presence. Nothing here is trusted:
 * the app layout verifies the session against the database on every render.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Statement links (UF-30) are for partners without an account: the token is the key.
  if (pathname.startsWith("/s/")) return NextResponse.next();
  // Invite links (UF-32) are opened before signing in; the page asks for the magic link.
  if (pathname.startsWith("/invite/")) return NextResponse.next();
  const hasCookie = Boolean(getSessionCookie(request));

  if (pathname === "/sign-in") {
    return hasCookie ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  }
  if (!hasCookie) {
    const url = new URL("/sign-in", request.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the auth API, Next internals and static files.
  matcher: ["/((?!api/|_next/|favicon\\.ico|icon\\.svg|.*\\.[a-zA-Z0-9]+$).*)"],
};
