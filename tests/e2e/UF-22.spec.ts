import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { addExpense, fillExpense, PNG, shortDate, todayInParis } from "./expenses";
import { connectWithKey, waitForConnected } from "./sources";

/**
 * UF-22 Add expense: Expenses → Add → amount, date, vendor, project or
 * Shared, paid by, receipt → Save → profit updates.
 *
 * Data: the mock RevenueCat project (projects Habit and Habit Web), a USD
 * workspace, and nothing sold today, so today's profit is minus what we spend.
 */
test("UF-22 an expense lands on its project, with its receipt, and profit updates", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf22"), "Studio", "USD");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");

  // A partner who pays for things personally.
  await page.goto("/settings/partners");
  await page.getByRole("link", { name: "Add partner" }).click();
  const partner = page.getByRole("dialog", { name: "Add partner" });
  await partner.getByLabel("Name").fill("Sam");
  await partner.getByLabel("Email").fill("sam@example.com");
  await partner.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByRole("row", { name: "Sam sam@example.com" })).toBeVisible();

  // Before: no expenses anywhere, the card reads —.
  await page.goto("/expenses");
  await expect(page.getByRole("table")).toContainText("—");
  await page.goto("/");
  await expect(page.getByRole("article", { name: "Expenses" })).toContainText("—");

  // Add: $49 on Habit, paid by Sam, with a receipt. The date defaults to today.
  const today = todayInParis();
  await addExpense(page, {
    amount: "49.00",
    vendor: "Figma",
    project: "Habit",
    paidBy: "Sam",
    category: "Design",
    receipt: { name: "figma-receipt.png", mimeType: "image/png", buffer: PNG },
  });
  const row = page.getByRole("row", { name: `Select row $49.00 Design Habit Sam Figma ${shortDate(today)}` });
  await expect(row).toBeVisible();

  // The receipt is kept and served to members only.
  await row.click();
  const drawer = page.getByRole("dialog", { name: "$49.00" });
  const receipt = drawer.getByRole("link", { name: "figma-receipt.png" });
  await expect(receipt).toBeVisible();
  const href = await receipt.getAttribute("href");
  const file = await page.request.get(href ?? "");
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("image/png");
  expect((await file.body()).equals(PNG)).toBe(true);
  const anonymous = await page.context().browser()?.newContext();
  const stranger = await anonymous?.request.get(new URL(href ?? "", page.url()).toString());
  expect(stranger?.status()).toBe(401);
  await anonymous?.close();

  // Edit the amount: $59.
  await fillExpense(drawer, { amount: "59" });
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByRole("row", { name: /\$59\.00 Design Habit Sam Figma/ })).toBeVisible();

  // Profit updates: today's profit is minus the expense; the Expenses card counts it, for Habit only.
  await page.goto("/");
  await page.getByRole("button", { name: "Gross volume" }).click();
  await page.getByRole("menuitem", { name: "Profit" }).click();
  await expect(page.getByRole("group", { name: "Profit" })).toContainText("−$59.00");
  await expect(page.getByRole("article", { name: "Expenses" })).toContainText("$59.00");
  await page.getByRole("article", { name: "Expenses" }).getByRole("link", { name: "View more" }).click();
  await expect(page).toHaveURL(/\/expenses/);
  await page.goto("/");
  await page.getByRole("button", { name: /^Project/ }).click();
  await page.getByRole("menuitem", { name: "Habit Web" }).click();
  await expect(page.getByRole("article", { name: "Expenses" })).toContainText("$0.00");

  // Another currency, Shared: kept in euros, counted in dollars at the day's rate (mock 1.08).
  await addExpense(page, { amount: "20,00", currency: "EUR", vendor: "OVH", project: "Shared", allocation: "Even", category: "Hosting" });
  await expect(page.getByRole("row", { name: /€20\.00 EUR Hosting Shared Studio OVH/ })).toBeVisible();
  await page.goto("/expenses?tab=shared");
  await expect(page.getByRole("row", { name: /Select row/ })).toHaveCount(1);
  await page.goto("/");
  await expect(page.getByRole("article", { name: "Expenses" })).toContainText("$80.60");

  // Delete asks first, then the row is gone.
  await page.goto("/expenses");
  await page.getByRole("row", { name: /OVH/ }).click();
  await page.getByRole("dialog", { name: "€20.00" }).getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete" });
  await expect(confirm).toContainText("OVH · €20.00");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("row", { name: /OVH/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Select row/ })).toHaveCount(1);
});
