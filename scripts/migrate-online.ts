/**
 * Applies pending migrations to another database, the online one included,
 * without a deploy (Vercel runs them on build; this is for when it can't):
 *   npm run migrate-online
 * Asks for the database URL like set-password: pasted, hidden, never printed.
 */
import { spawnSync } from "node:child_process";
import { ask, databaseUrl } from "./set-password";

async function main() {
  const url = databaseUrl(await ask("Database URL: "));
  if (!url) throw new Error("No database URL in what was pasted: it starts with postgresql://. Nothing was changed.");
  // drizzle.config.ts prefers DATABASE_URL_UNPOOLED, and variables already set win over .env.local.
  const run = spawnSync("npx", ["drizzle-kit", "migrate"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, DATABASE_URL_UNPOOLED: url } });
  const out = `${run.stdout}${run.stderr}`.replaceAll(url, "<database URL>");
  if (run.status !== 0) throw new Error(out.trim() || "Migration failed.");
  console.log("Migrations applied.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
