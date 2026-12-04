import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { WORKSPACE_COOKIE, listWorkspaces } from "@/lib/workspace";

/** Workspace switcher: remember the chosen workspace in a cookie, then go Home. */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/sign-in", request.url), 303);

  const form = await request.formData();
  const workspaceId = String(form.get("workspaceId") ?? "");
  const mine = await listWorkspaces(session.user.id);
  if (!mine.some((w) => w.id === workspaceId)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const response = NextResponse.redirect(new URL("/", request.url), 303);
  response.cookies.set(WORKSPACE_COOKIE, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return response;
}
