import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, openConnection, waitForConnected } from "./sources";

/**
 * UF-03 Stripe key fallback: Use a key → paste restricted key → scopes checked → Save → Syncing, then Connected.
 * UF-06 Backfill: months fill in; history shows in Revenue.
 * UF-36 Other currency: a EUR sale settled in USD keeps its original in the drawer.
 */
test("UF-03 a restricted key is checked scope by scope, then backfilled", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf03"), "Studio");

  // A key missing scopes is refused and the list says which.
  await connectWithKey(page, "Stripe", "rk_live_mock_noscope");
  const drawer = page.getByRole("dialog", { name: "Connect" });
  const checks = drawer.getByRole("list", { name: "Use a key" });
  await expect(checks).toBeVisible();
  await expect(checks.getByRole("listitem").filter({ hasText: "Charges" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toHaveCount(0);

  // A bad key is rejected outright.
  await drawer.getByRole("textbox", { name: "Use a key" }).fill("rk_live_nope");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(drawer.getByRole("alert")).toHaveText("Key rejected");

  // The full key connects: toast, then the connection drawer.
  await drawer.getByRole("textbox", { name: "Use a key" }).fill("rk_live_mock_full");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Connected");
  await expect(page).toHaveURL(/connection=/);
  await expect(page.getByRole("dialog", { name: "Studio Stripe" })).toBeVisible();

  await waitForConnected(page, "Studio Stripe");

  // The account became a suggested project (PRJ-1) and every entry is mapped to it.
  await page.goto("/projects");
  await expect(page.getByRole("cell", { name: "Studio Stripe" })).toBeVisible();
  await page.goto("/revenue/unmapped");
  await expect(page.getByRole("complementary", { name: "Revenue" }).getByRole("link", { name: "Unmapped" })).not.toContainText(/\d/);

  // Revenue → Transactions shows the backfilled history by status.
  await page.goto("/revenue?range=12m");
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /\$290\.00/ })).toBeVisible(); // yearly plan
  await expect(table.getByRole("row", { name: /\$54\.00/ })).toBeVisible(); // EUR sale settled in USD
  await expect(table.getByRole("row", { name: /\$9\.99/ })).toHaveCount(0); // test mode never shows
  await expect(table.getByRole("row", { name: /Succeeded/ }).first()).toBeVisible();

  await page.goto("/revenue?tab=refunded&range=12m");
  await expect(page.getByRole("row", { name: /−\$29\.00/ })).toBeVisible(); // the refund, negative with U+2212
  await expect(page.getByRole("row", { name: /^Select row \$29\.00/ })).toBeVisible(); // the refunded sale
  await expect(page.getByRole("row", { name: /Refunded/ })).toHaveCount(2);

  await page.goto("/revenue?tab=disputed&range=12m");
  await expect(page.getByRole("row", { name: /Disputed/ }).first()).toBeVisible();

  // UF-36: the drawer keeps the original EUR amount next to the settled one.
  await page.goto("/revenue?range=12m");
  await table.getByRole("row", { name: /\$54\.00/ }).click();
  const entry = page.getByRole("dialog", { name: "$54.00" });
  await expect(entry).toBeVisible();
  await expect(entry.getByText("€50.00")).toBeVisible();
  await expect(entry.getByText("Net volume", { exact: true })).toBeVisible();

  // Sources filter chip lists the connection.
  await page.goto("/revenue?range=12m");
  await page.getByRole("button", { name: /Source/ }).click();
  await page.getByRole("menuitem", { name: /Studio Stripe/ }).click();
  await expect(page).toHaveURL(/source=/);
  await expect(table.getByRole("row", { name: /\$290\.00/ })).toBeVisible();

  // The connection drawer shows the account source mapped to its project.
  await openConnection(page, "Studio Stripe");
  const conn = page.getByRole("dialog", { name: "Studio Stripe" });
  await expect(conn.getByRole("combobox", { name: /Project · Studio Stripe/ })).toHaveValue(/.+/);
  await expect(conn.getByRole("combobox", { name: /Project · Ledger SaaS/ })).toBeVisible();
});
