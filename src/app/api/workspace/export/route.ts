import { exportEverything } from "@/exports/everything";
import { getSession } from "@/lib/auth";
import { getCurrentWorkspace } from "@/lib/workspace";

/** Settings → Data → Export (PLT-5): the whole workspace as JSON, owner only. */
export async function GET() {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401 });
  const workspace = await getCurrentWorkspace(session.user.id);
  if (!workspace || workspace.role !== "owner") return new Response(null, { status: 404 });
  const chunks = exportEverything(workspace);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
  const day = new Date().toISOString().slice(0, 10);
  const slug = workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "workspace";
  return new Response(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="ledger-${slug}-${day}.json"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
