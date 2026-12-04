import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getFile } from "@/expenses/store";
import { accessFor } from "@/lib/access";
import { getSession } from "@/lib/auth";
import { getCurrentWorkspace } from "@/lib/workspace";

/**
 * A stored receipt or proof, for members of its workspace only. Images are
 * served under a sandbox policy so they can show but never run anything;
 * PDFs go to the browser's own viewer, which a sandboxed document can't open.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace) return new Response(null, { status: 404 });
  const { id } = await params;
  const file = await getFile(workspace.id, id);
  if (!file) return new Response(null, { status: 404 });
  if (workspace.role === "cofounder") {
    // A partner sees the proofs of their own payouts, nothing else.
    const { partnerId } = await accessFor(workspace.id, session.user.id, workspace.role);
    const [proof] = partnerId
      ? await db
          .select({ id: schema.payout.id })
          .from(schema.payout)
          .where(and(eq(schema.payout.workspaceId, workspace.id), eq(schema.payout.partnerId, partnerId), eq(schema.payout.proofId, file.id)))
          .limit(1)
      : [];
    if (!proof) return new Response(null, { status: 404 });
  }
  return new Response(new Uint8Array(file.data), {
    headers: {
      "content-type": file.contentType,
      "content-length": String(file.size),
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      "cache-control": "private, no-store",
      ...(file.contentType === "application/pdf" ? {} : { "content-security-policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }),
      "x-content-type-options": "nosniff",
    },
  });
}
