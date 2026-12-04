import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Partner } from "@/db/schema";
import { audit } from "@/lib/audit";

/**
 * Partners (SPEC.md → Data model `partner`): people who share in a project's
 * profit or paid an expense themselves. Split rules attach them to projects
 * (Milestone 5); access to the app comes with an invite (Milestone 8).
 */

export class PartnerError extends Error {}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `taxRate`: a percent with up to three decimals, 0 to 100 ("32", "25.8"); null clears it, undefined leaves it. */
export type PartnerInput = { name: string; email: string | null; taxRate?: string | null };

const RATE = /^\d{1,3}(\.\d{1,3})?$/;

export function checkPartner(input: PartnerInput): PartnerInput {
  const name = input.name.trim();
  const email = input.email?.trim().toLowerCase() || null;
  if (name === "" || name.length > 80) throw new PartnerError("name");
  if (email !== null && (email.length > 200 || !EMAIL.test(email))) throw new PartnerError("email");
  if (input.taxRate === undefined) return { name, email };
  const taxRate = input.taxRate?.trim().replace(",", ".") || null;
  if (taxRate !== null && (!RATE.test(taxRate) || Number(taxRate) > 100)) throw new PartnerError("rate");
  return { name, email, taxRate: taxRate === null ? null : String(Number(taxRate)) };
}

export async function listPartners(workspaceId: string): Promise<Partner[]> {
  return db
    .select()
    .from(schema.partner)
    .where(and(eq(schema.partner.workspaceId, workspaceId), isNull(schema.partner.archivedAt)))
    .orderBy(schema.partner.name);
}

export async function getPartner(workspaceId: string, id: string): Promise<Partner | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db
    .select()
    .from(schema.partner)
    .where(and(eq(schema.partner.id, id), eq(schema.partner.workspaceId, workspaceId)))
    .limit(1);
  return row ?? null;
}

export async function savePartner(workspaceId: string, actorUserId: string | null, id: string | null, input: PartnerInput): Promise<Partner> {
  const values = checkPartner(input);
  if (id) {
    const before = await getPartner(workspaceId, id);
    if (!before) throw new PartnerError("missing");
    const [row] = await db
      .update(schema.partner)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(schema.partner.id, id), eq(schema.partner.workspaceId, workspaceId)))
      .returning();
    if (!row) throw new PartnerError("missing");
    await audit(workspaceId, actorUserId, "partner.update", `partner:${id}`, { before: { name: before.name, email: before.email, taxRate: before.taxRate }, after: values });
    return row;
  }
  const [row] = await db.insert(schema.partner).values({ workspaceId, ...values }).returning();
  if (!row) throw new PartnerError("insert");
  await audit(workspaceId, actorUserId, "partner.create", `partner:${row.id}`, { after: values });
  return row;
}
