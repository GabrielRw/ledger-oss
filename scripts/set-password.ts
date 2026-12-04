/**
 * Sets the password an existing user signs in with (there is no sign-up).
 * Everything is typed in the terminal, hidden, and never printed:
 *   npm run set-password -- you@example.com
 * The database URL prompt takes the online database's DATABASE_URL_UNPOOLED
 * (Vercel → Storage → .env.local tab); Enter keeps the one in .env.local.
 */
import { readFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";

const MIN_LENGTH = 12; // as in src/lib/auth.ts

/**
 * One hidden answer from the terminal: nothing typed or pasted is shown. A
 * paste may hold several lines (Vercel copies a whole .env block): input ends
 * at a line break followed by a short pause, so all of it is kept.
 */
export function ask(question: string): Promise<string> {
  process.stdout.write(question);
  const stdin = process.stdin;
  if (stdin.isTTY) stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let answer = "";
    let timer: NodeJS.Timeout | undefined;
    const finish = () => {
      stdin.off("data", onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      resolve(answer.replace(/\u001b\[20[01]~/g, "").trim());
    };
    const onData = (chunk: string) => {
      clearTimeout(timer);
      for (const ch of chunk) {
        if (ch === "\u0003") process.exit(130); // Ctrl-C
        if (ch === "\u007f" || ch === "\b") answer = answer.slice(0, -1);
        else answer += ch;
      }
      const pasting = answer.lastIndexOf("\u001b[200~") > answer.lastIndexOf("\u001b[201~");
      if (!pasting && /[\r\n]\s*$/.test(answer)) timer = setTimeout(finish, 300);
    };
    stdin.on("data", onData);
  });
}

/** The online URL from whatever was pasted: a bare URL, one .env line, or the whole block. */
export function databaseUrl(pasted: string): string | null {
  const unpooled = /DATABASE_URL_UNPOOLED\s*=\s*["']?(postgres(?:ql)?:\/\/[^"'\s]+)/.exec(pasted);
  if (unpooled) return unpooled[1]!;
  return /postgres(?:ql)?:\/\/[^"'\s]+/.exec(pasted)?.[0] ?? null;
}

export function localUrl(): string {
  const line = readFileSync(".env.local", "utf8")
    .split("\n")
    .find((l) => l.startsWith("DATABASE_URL="));
  if (!line) throw new Error("No DATABASE_URL in .env.local.");
  return line.slice("DATABASE_URL=".length).replace(/^"|"$/g, "");
}

/** Hashes like Better Auth and stores it on the user's credential account (created if missing). */
export async function setPassword(url: string, email: string, password: string): Promise<void> {
  const sql = postgres(url, { max: 1, prepare: false });
  try {
    const [user] = await sql<{ id: string }[]>`SELECT id FROM "user" WHERE email = ${email}`;
    if (!user) throw new Error(`No user ${email} in that database.`);
    const hash = await hashPassword(password);
    const updated = await sql`UPDATE account SET password = ${hash}, updated_at = now() WHERE user_id = ${user.id} AND provider_id = 'credential'`;
    if (updated.count === 0) {
      await sql`INSERT INTO account (id, account_id, provider_id, user_id, password) VALUES (${crypto.randomUUID()}, ${user.id}, 'credential', ${user.id}, ${hash})`;
    }
  } finally {
    await sql.end();
  }
}

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Usage: npm run set-password -- you@example.com");

  const pasted = await ask("Database URL (Enter for this Mac): ");
  const url = pasted === "" ? localUrl() : databaseUrl(pasted);
  if (!url) throw new Error("No database URL in what was pasted: it starts with postgresql://. Nothing was changed.");
  const password = await ask("New password: ");
  if (password.length < MIN_LENGTH) throw new Error(`At least ${MIN_LENGTH} characters.`);
  if ((await ask("Again: ")) !== password) throw new Error("The two passwords differ.");

  await setPassword(url, email, password);
  console.log(`Password set for ${email}.`);
}

if (process.argv[1]?.endsWith("set-password.ts")) main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
