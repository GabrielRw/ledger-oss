import { and, asc, eq, gt, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";
import type { Workspace } from "@/db/schema";
import { json, plain } from "./plain";

/**
 * Settings → Data → Export (PLT-5, UF-38): everything the workspace holds, as
 * one JSON file, to keep or to take elsewhere before Delete workspace. Money
 * stays exact (minor units as strings) and files come base64-encoded. No
 * secrets leave: keys, tokens, webhook secrets and invite or statement link
 * tokens stay behind, and so do sign-in records, which belong to people.
 * Streamed table by table, big tables a page at a time, so memory stays flat.
 */

type Scoped = PgTable & { id: PgColumn; workspaceId: PgColumn };
type Section = { key: string; table: Scoped; omit?: readonly string[] };

const PAGE = 500;

const SECTIONS: readonly Section[] = [
  { key: "projects", table: schema.project },
  { key: "partners", table: schema.partner },
  { key: "projectPartners", table: schema.projectPartner },
  { key: "splitRules", table: schema.splitRule },
  { key: "connections", table: schema.connection, omit: ["tokenEnc", "webhookSecretEnc", "webhookAuthEnc"] },
  { key: "sources", table: schema.source },
  { key: "entries", table: schema.entry },
  { key: "subscriptions", table: schema.subscription },
  { key: "expenses", table: schema.expense },
  { key: "recurringExpenses", table: schema.recurringExpense },
  { key: "expenseRules", table: schema.expenseRule },
  { key: "monthCloses", table: schema.monthClose },
  { key: "periods", table: schema.period },
  { key: "allocations", table: schema.allocation },
  { key: "payouts", table: schema.payout },
  { key: "taxRates", table: schema.taxRate },
  { key: "storePayments", table: schema.storePayment },
  { key: "declarations", table: schema.declaration },
  { key: "invites", table: schema.invite, omit: ["tokenHash"] },
  { key: "files", table: schema.file },
  { key: "auditLog", table: schema.auditLog },
];


async function* rows(section: Section, workspaceId: string): AsyncGenerator<Record<string, unknown>> {
  let after: string | null = null;
  for (;;) {
    const where: SQL | undefined = after === null ? eq(section.table.workspaceId, workspaceId) : and(eq(section.table.workspaceId, workspaceId), gt(section.table.id, after));
    const page = (await db.select().from(section.table).where(where).orderBy(asc(section.table.id)).limit(PAGE)) as Record<string, unknown>[];
    for (const r of page) yield plain(r, section.omit);
    if (page.length < PAGE) return;
    after = String(page[page.length - 1]?.id);
  }
}

/** The export, as chunks of one JSON document. */
export async function* exportEverything(workspace: Workspace, now = new Date()): AsyncGenerator<string> {
  const [ws] = await db.select().from(schema.workspace).where(eq(schema.workspace.id, workspace.id)).limit(1);
  const members = await db
    .select({ email: schema.user.email, name: schema.user.name, role: schema.membership.role, since: schema.membership.createdAt })
    .from(schema.membership)
    .innerJoin(schema.user, eq(schema.membership.userId, schema.user.id))
    .where(eq(schema.membership.workspaceId, workspace.id));
  yield `{"format":"ledger-export","version":1,"exportedAt":${json(now.toISOString())},"workspace":${json(plain(ws ?? {}))},"members":${json(members)}`;
  for (const section of SECTIONS) {
    yield `,${json(section.key)}:[`;
    let first = true;
    for await (const r of rows(section, workspace.id)) {
      yield (first ? "" : ",") + json(r);
      first = false;
    }
    yield "]";
  }
  yield "}\n";
}
