import type { Workspace } from "@/db/schema";
import { db, schema } from "@/db";
import { dayIn, isoDay } from "@/lib/calendar";
import { audit } from "@/lib/audit";
import { declarationPeriods, periodFromKey } from "./periods";
import { periodFigures } from "./status";
import { loadMicro } from "./store";

/** UF-41: Mark declared, with the amount paid. The period's figures are kept as they were declared. */

export class DeclarationError extends Error {}

export async function markDeclared(workspace: Workspace, actorUserId: string | null, periodKey: string, paid: bigint, now = new Date()): Promise<void> {
  if (paid < 0n) throw new DeclarationError("paid");
  const today = dayIn(now, workspace.timezone);
  const period = periodFromKey(periodKey);
  if (!period || !declarationPeriods(workspace, today).some((p) => p.key === period.key)) throw new DeclarationError("missing");
  if (period.end >= today) throw new DeclarationError("open");
  const micro = await loadMicro(workspace);
  const [figures] = await periodFigures(workspace, micro, [period]);
  if (!figures) throw new DeclarationError("missing");
  if (figures.declaration) throw new DeclarationError("declared");
  const lines = figures.byActivity.map((a) => ({ activity: a.activity, received: a.received.toString(), contributions: a.contributions.toString() }));
  await db
    .insert(schema.declaration)
    .values({ workspaceId: workspace.id, period: period.key, dueOn: isoDay(period.dueOn), lines, declaredAt: now, paid, declaredBy: actorUserId })
    .onConflictDoNothing();
  await audit(workspace.id, actorUserId, "declaration.declared", `declaration:${period.key}`, {
    after: { period: period.key, received: figures.received, contributions: figures.contributions, paid },
  });
}
