import { defineConfig } from "drizzle-kit";
import { loadLocalEnv } from "./src/lib/load-env";

loadLocalEnv();

// Migrations need a direct connection; Neon's pooled one (DATABASE_URL on Vercel) goes through PgBouncer.
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
