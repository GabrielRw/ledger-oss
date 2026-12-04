import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { addExpense, monthsBefore, shortDate, todayInParis } from "./expenses";
import { connectWithKey, waitForConnected } from "./sources";

/**
 * UF-23 Recurring expense: Add → Repeat monthly or yearly → Amortize on or
 * off → posts on its own. Started in the past, a template posts every date
 * that has come; the hourly job posts the next ones (src/lib/recurrence.ts
 * has the schedule's unit tests).
 */
test("UF-23 recurring expenses post on their own, amortized ones as twelfths", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf23"), "Studio", "USD");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");
  const today = todayInParis();

  // Apple Developer Program, $99 a year from three months ago, amortized: $8.25 a month, four posted so far.
  const start = monthsBefore(today, 3);
  await addExpense(page, { amount: "99", vendor: "Apple Developer", project: "Habit", category: "Developer", date: start, repeat: "Yearly", amortize: true });
  const apple = page.getByRole("row", { name: /\$8\.25 Developer Habit Studio Apple Developer/ });
  await expect(apple).toHaveCount(4);
  for (let n = 0; n <= 3; n++) await expect(page.getByRole("row", { name: new RegExp(`Apple Developer ${shortDate(monthsBefore(today, 3 - n))}$`) })).toBeVisible();

  // Notion, $10 a month from two months ago, not amortized: three postings of $10.
  await addExpense(page, { amount: "10", vendor: "Notion", project: "Shared", allocation: "Even", category: "Tools", date: monthsBefore(today, 2), repeat: "Monthly" });
  await expect(page.getByRole("row", { name: /\$10\.00 Tools Shared Studio Notion/ })).toHaveCount(3);

  // A yearly one that isn't amortized posts the whole amount once a year.
  await addExpense(page, { amount: "120", vendor: "1Password", project: "Habit Web", date: monthsBefore(today, 1), repeat: "Yearly" });
  await expect(page.getByRole("row", { name: /\$120\.00 — Habit Web Studio 1Password/ })).toHaveCount(1);

  // Recurring lists each template with its next date.
  await page.goto("/expenses/recurring");
  await expect(page.getByRole("row", { name: `$99.00 Yearly · Amortize Developer Habit Apple Developer ${shortDate(monthsBefore(today, -1))}` })).toBeVisible();
  await expect(page.getByRole("row", { name: `$10.00 Monthly Tools Shared Notion ${shortDate(monthsBefore(today, -1))}` })).toBeVisible();
  await expect(page.getByRole("row", { name: `$120.00 Yearly — Habit Web 1Password ${shortDate(monthsBefore(monthsBefore(today, 1), -12))}` })).toBeVisible();

  // The drawer shows what it posts each month; Archive stops it and keeps what it posted.
  await page.getByRole("row", { name: /Apple Developer/ }).click();
  const drawer = page.getByRole("dialog", { name: "$99.00" });
  await expect(drawer.getByRole("definition").filter({ hasText: "$8.25" })).toBeVisible();
  await drawer.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("row", { name: /Apple Developer/ })).toHaveCount(0);
  await page.goto("/expenses");
  await expect(apple).toHaveCount(4);

  // A posting shows where it came from.
  await apple.first().click();
  await expect(page.getByRole("dialog", { name: "$8.25" }).getByRole("link", { name: "Yearly · Amortize" })).toBeVisible();

  // Each date posted once: 4 + 3 + 1. Postings carry their template and number, so two runs can't double one.
  await page.goto("/expenses");
  await expect(page.getByRole("row", { name: /Select row/ })).toHaveCount(8);
});
