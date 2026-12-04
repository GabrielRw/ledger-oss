import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, mapSourceInDrawer, openConnection, waitForConnected } from "./sources";

/**
 * UF-11 Fix unmapped: Revenue → Unmapped → select rows → Assign → optional
 * Always rule. The sidebar count follows; Always maps the source so the next
 * entries land in the project on their own.
 */
test("UF-11 unmapped rows are assigned in bulk, with an Always rule for the source", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf11"), "Studio");
  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");

  // Unmap the account source: its entries lose their inherited project.
  await openConnection(page, "Studio Stripe");
  const conn = page.getByRole("dialog", { name: "Studio Stripe" });
  await mapSourceInDrawer(page, "Studio Stripe", "Studio Stripe", null);
  const sidebarCount = page.getByRole("complementary", { name: "Revenue" }).getByRole("link", { name: "Unmapped" });
  await page.goto("/revenue/unmapped");
  await expect(sidebarCount).toContainText(/[1-9]/);
  const table = page.getByRole("table");
  const before = await table.getByRole("row", { name: /Select row/ }).count();
  expect(before).toBeGreaterThan(3);

  // Select two rows: the bulk bar shows "2 selected", the filters step aside.
  await table.getByRole("checkbox", { name: "Select row" }).nth(0).check();
  await table.getByRole("checkbox", { name: "Select row" }).nth(1).check();
  const bulk = page.getByRole("form", { name: "2 selected" });
  await expect(bulk).toBeVisible();
  await bulk.getByRole("combobox", { name: "Project" }).selectOption({ label: "Studio Stripe" });
  await bulk.getByRole("button", { name: "Assign" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(table.getByRole("row", { name: /Select row/ })).toHaveCount(before - 2);

  // Select all → Assign with Always: every row goes, the source is mapped, the count is gone.
  await table.getByRole("checkbox", { name: "Select all" }).check();
  const all = page.getByRole("form", { name: `${before - 2} selected` });
  await all.getByRole("combobox", { name: "Project" }).selectOption({ label: "Studio Stripe" });
  await all.getByRole("checkbox", { name: "Always" }).check();
  await all.getByRole("button", { name: "Assign" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(table.getByRole("row", { name: /Select row/ })).toHaveCount(0);
  await expect(sidebarCount).not.toContainText(/\d/);

  await openConnection(page, "Studio Stripe");
  await expect(conn.getByRole("combobox", { name: "Project · Studio Stripe", exact: true })).toHaveValue(/.+/);
  await page.goto("/revenue?range=12m");
  await expect(page.getByRole("row", { name: /\$290\.00.*Studio Stripe/ })).toBeVisible();
});
