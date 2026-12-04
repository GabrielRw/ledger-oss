import { existsSync } from "node:fs";

/**
 * Loads `.env.local` (then `.env`) into `process.env` for tools that run
 * outside Next.js: drizzle-kit, Vitest and Playwright. Existing variables win,
 * the same way `node --env-file` behaves. Next.js loads `.env.local` itself.
 */
export function loadLocalEnv(): void {
  for (const file of [".env.local", ".env"]) {
    if (!existsSync(file)) continue;
    try {
      process.loadEnvFile(file);
    } catch {
      // A malformed or unreadable file is reported by env.ts when a key is missing.
    }
  }
}
