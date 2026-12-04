import { expect, type Page } from "@playwright/test";

const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://localhost:8025";

type MailpitSearch = { messages: { ID: string; To: { Address: string }[]; Created: string }[] };
type MailpitMessage = { Text: string };

/** The newest magic link Mailpit holds for `email`, waiting up to `timeoutMs`. */
export async function fetchMagicLink(email: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}&limit=1`);
    if (res.ok) {
      const data = (await res.json()) as MailpitSearch;
      const hit = data.messages?.[0];
      if (hit) {
        const msg = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${hit.ID}`)).json()) as MailpitMessage;
        const link = /https?:\/\/\S+/.exec(msg.Text)?.[0];
        if (link) {
          // Consume it so a second sign-in for the same address never sees a stale link.
          await fetch(`${MAILPIT_URL}/api/v1/messages`, {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ IDs: [hit.ID] }),
          });
          return link;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No magic link for ${email} in Mailpit at ${MAILPIT_URL}`);
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Sign-in page → magic link → signed-in session. Stops wherever the app sends the user next. */
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Link sent")).toBeVisible();
  const link = await fetchMagicLink(email);
  await page.goto(link);
}

/** UF-01 in one go: a fresh user with a workspace, landing on Home. */
export async function signUpWithWorkspace(page: Page, email: string, name = "Studio", currency = "EUR"): Promise<void> {
  await signIn(page, email);
  await expect(page).toHaveURL(/\/onboarding\/workspace$/);
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Currency").selectOption(currency);
  await page.getByLabel("Timezone").selectOption("Europe/Paris");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
}

/** The newest email to `email` whose subject contains `subject`, waiting up to `timeoutMs`. */
export async function fetchMail(email: string, subject: string, timeoutMs = 15_000): Promise<{ subject: string; text: string } | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email} subject:"${subject}"`)}&limit=1`);
    if (res.ok) {
      const data = (await res.json()) as MailpitSearch;
      const hit = data.messages?.[0];
      if (hit) {
        const msg = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${hit.ID}`)).json()) as MailpitMessage & { Subject: string };
        return { subject: msg.Subject, text: msg.Text };
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/** How many emails to `email` have `subject` in their subject (no waiting). */
export async function countMail(email: string, subject: string): Promise<number> {
  const res = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${email} subject:"${subject}"`)}&limit=50`);
  return res.ok ? ((await res.json()) as MailpitSearch).messages.length : 0;
}

/** Runs the hourly jobs now, as the cron would (needs CRON_SECRET in .env.local). */
export async function runJobs(page: Page, job?: "micro-alerts" | "post-recurring" | "reconcile-all" | "notify"): Promise<Record<string, number>> {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new Error("CRON_SECRET is not set in .env.local");
  const res = await page.request.get(`/api/jobs/run${job ? `?job=${job}` : ""}`, { headers: { authorization: `Bearer ${secret}` } });
  expect(res.status()).toBe(200);
  return ((await res.json()) as { ran: Record<string, number> }).ran;
}
