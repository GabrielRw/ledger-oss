/**
 * Gives a partner their own sign-in without email (UF-32 without the link):
 * creates their user, joins them to the workspace as cofounder, links them to
 * their partner record (which scopes what they see), and sets a password.
 *   npm run add-partner -- alex@example.com Alex
 * With --owner they join as a second owner instead: the same view and rights
 * as the owner (everything, editable); their partner record is left unlinked.
 * Prompts like set-password: database URL, then the password, hidden.
 */
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { ask, databaseUrl, localUrl, setPassword } from "./set-password";

const MIN_LENGTH = 12; // as in src/lib/auth.ts

/** Joins `email` to the workspace of the active partner named `partnerName`: as that partner, or as a second owner. */
export async function addPartner(url: string, email: string, partnerName: string, role: "cofounder" | "owner" = "cofounder"): Promise<void> {
  const sql = postgres(url, { max: 1, prepare: false });
  try {
    await sql.begin(async (tx) => {
      const partners = await tx<{ id: string; workspace_id: string; user_id: string | null }[]>`
        SELECT id, workspace_id, user_id FROM partner WHERE lower(name) = lower(${partnerName}) AND archived_at IS NULL`;
      if (partners.length !== 1) throw new Error(partners.length === 0 ? `No partner named ${partnerName}.` : `Several partners named ${partnerName}.`);
      const p = partners[0]!;

      const [existing] = await tx<{ id: string }[]>`SELECT id FROM "user" WHERE email = ${email}`;
      const userId = existing?.id ?? randomBytes(24).toString("base64url");
      if (!existing) await tx`INSERT INTO "user" (id, name, email, email_verified) VALUES (${userId}, ${partnerName}, ${email}, true)`;
      if (p.user_id && p.user_id !== userId) throw new Error(`${partnerName} is already linked to another account.`);

      const [member] = await tx<{ role: string }[]>`SELECT role FROM membership WHERE user_id = ${userId} AND workspace_id = ${p.workspace_id}`;
      if (member?.role === "owner" && role !== "owner") throw new Error(`${email} owns this workspace.`);
      if (!member) await tx`INSERT INTO membership (user_id, workspace_id, role) VALUES (${userId}, ${p.workspace_id}, ${role}::membership_role)`;
      else if (member.role !== role) await tx`UPDATE membership SET role = ${role}::membership_role WHERE user_id = ${userId} AND workspace_id = ${p.workspace_id}`;
      // A cofounder's view is scoped by their partner record; an owner sees everything.
      if (role === "cofounder") await tx`UPDATE partner SET user_id = ${userId}, email = coalesce(email, ${email}), updated_at = now() WHERE id = ${p.id}`;
      else await tx`UPDATE partner SET user_id = NULL, email = coalesce(email, ${email}), updated_at = now() WHERE id = ${p.id} AND user_id = ${userId}`;
    });
  } finally {
    await sql.end();
  }
}

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  const owner = process.argv.includes("--owner");
  const partnerName = process.argv.slice(3).filter((a) => a !== "--owner").join(" ").trim();
  if (!email || !partnerName) throw new Error("Usage: npm run add-partner -- partner@example.com PartnerName [--owner]");

  const pasted = await ask("Database URL (Enter for this Mac): ");
  const url = pasted === "" ? localUrl() : databaseUrl(pasted);
  if (!url) throw new Error("No database URL in what was pasted: it starts with postgresql://. Nothing was changed.");
  const password = await ask(`Password for ${email}: `);
  if (password.length < MIN_LENGTH) throw new Error(`At least ${MIN_LENGTH} characters.`);
  if ((await ask("Again: ")) !== password) throw new Error("The two passwords differ.");

  await addPartner(url, email, partnerName, owner ? "owner" : "cofounder");
  await setPassword(url, email, password);
  console.log(owner ? `${email} can sign in as a second owner.` : `${email} can sign in as ${partnerName}.`);
}

if (process.argv[1]?.endsWith("add-partner.ts"))
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
