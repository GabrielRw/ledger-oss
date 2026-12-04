import { expect, test } from "@playwright/test";
import { todayInParis } from "./expenses";
import { countMail, fetchMail, runJobs } from "./helpers";
import { noonOn, quietStudio, sale } from "./studio";

const MOCK = process.env.MOCK_PROVIDERS_URL ?? "http://localhost:4010";

/**
 * UF-37 Notifications: month ready to close, payout due, sync error → email
 * and in-app → fixed from the link. The hourly job runs on demand here.
 * Data: last month Habit sold $100; Sam has 50% of Habit's profit.
 */
test("UF-37 notifications: ready to close, payout due, a sync error; each once, fixed from the link", async ({ page }) => {
  test.skip(Number(todayInParis().slice(8, 10)) <= 2, "a month is ready to close from the 3rd");
  const monthShort = (m: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const monthLabel = (m: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const key = `rc_mock_flaky_${Date.now()}`;
  const studio = await quietStudio(page, "uf37", "USD", key);
  await sale(page.request, studio, 100, noonOn(studio.lastMonth, 10));

  await page.goto("/projects");
  await page.getByRole("row", { name: /^Habit \$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Habit" })).toBeVisible();
  const habit = page.url().split("?")[0] as string;
  await page.goto(`${habit}?tab=split&add=1`);
  await page.getByRole("dialog", { name: "Add partner" }).getByLabel("Name").fill("Sam");
  await page.getByRole("dialog", { name: "Add partner" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByRole("row", { name: /^Sam / }).click();
  const rule = page.getByRole("dialog", { name: "Sam" });
  await rule.getByRole("textbox", { name: "Percent" }).fill("50");
  await rule.getByLabel("Effective from").selectOption(studio.lastMonth);
  await rule.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // Last month passes its checks: an email, and a banner until it's closed.
  const closeSubject = `${monthShort(studio.lastMonth)} · Close`;
  await runJobs(page, "notify");
  const closeMail = await fetchMail(studio.email, closeSubject);
  const closeLink = /https?:\/\/\S+\/reports\?month=\d{4}-\d{2}/.exec(closeMail?.text ?? "")?.[0];
  expect(closeLink).toContain(`/reports?month=${studio.lastMonth}`);
  await page.goto("/");
  const banner = page.getByRole("note").filter({ hasText: `${monthShort(studio.lastMonth)} · Open` });
  await expect(banner).toBeVisible();
  await page.goto(closeLink as string);
  await page.getByRole("dialog", { name: monthLabel(studio.lastMonth) }).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close" }).getByRole("button", { name: "Close" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Closed" })).toBeVisible();
  await page.goto("/");
  await expect(banner).toHaveCount(0);

  // Closed: Sam's share is due, by email with the way to Record it.
  await runJobs(page, "notify");
  const due = await fetchMail(studio.email, `Due · ${monthShort(studio.lastMonth)}`);
  expect(due?.text).toContain("Sam · Habit · $50.00");
  expect(due?.text).toMatch(/Record: https?:\/\/\S+\/payouts/);

  // The key stops working: the next sync marks it, then an email and a banner that lead to Reconnect.
  await fetch(`${MOCK}/__mock/revoke?key=${key}`, { method: "POST" });
  await runJobs(page, "reconcile-all");
  await runJobs(page, "notify");
  const sync = await fetchMail(studio.email, "Habit Apps · RevenueCat disconnected");
  const fix = /https?:\/\/\S+\/settings\/sources\?connection=[0-9a-f-]{36}/.exec(sync?.text ?? "")?.[0];
  expect(fix).toBeTruthy();
  await page.goto("/expenses");
  const broken = page.getByRole("note").filter({ hasText: "Habit Apps · RevenueCat disconnected" });
  await expect(broken).toBeVisible();
  await broken.getByRole("link", { name: "Reconnect" }).click();
  await expect(page.getByRole("dialog", { name: "Habit Apps" })).toBeVisible();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(new URL(fix as string).pathname + new URL(fix as string).search);

  // Each went once.
  await runJobs(page, "notify");
  expect(await countMail(studio.email, closeSubject)).toBe(1);
  expect(await countMail(studio.email, `Due · ${monthShort(studio.lastMonth)}`)).toBe(1);
  expect(await countMail(studio.email, "Habit Apps · RevenueCat disconnected")).toBe(1);
});
