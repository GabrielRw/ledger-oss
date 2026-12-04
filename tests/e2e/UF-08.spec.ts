import { expect, test } from "@playwright/test";
import { fetchMagicLink, signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, openConnection, waitForConnected } from "./sources";

/**
 * UF-08 Reconnect or disconnect: Disconnect → confirm with re-auth (the
 * emailed link) → the source reads Expired and its history stays; Reconnect
 * with a key → Connected again. A key that lost scopes is refused with the
 * failing scope, the connection untouched.
 */
test("UF-08 disconnect keeps the history; reconnect with a key restores the source", async ({ page }) => {
  const email = uniqueEmail("uf08");
  await signUpWithWorkspace(page, email, "Studio");
  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");

  // Disconnect asks for confirmation in a modal.
  await openConnection(page, "Studio Stripe");
  const conn = page.getByRole("dialog", { name: "Studio Stripe" });
  await conn.getByRole("button", { name: "Disconnect" }).click();
  const modal = page.getByRole("dialog", { name: "Disconnect" });
  await expect(modal).toBeVisible();
  await expect(modal.getByText("Studio Stripe")).toBeVisible();
  await modal.getByRole("button", { name: "Disconnect" }).click();
  await expect(modal.getByRole("status")).toHaveText("Link sent");
  // The link confirms the owner and brings the confirmation back.
  await page.goto(await fetchMagicLink(email));
  await expect(page).toHaveURL(/\/settings\/sources\?connection=[0-9a-f-]{36}&disconnect=1$/);
  await page.getByRole("dialog", { name: "Disconnect" }).getByRole("button", { name: "Disconnect" }).click();

  // The row reads Expired; the entries are still in Revenue.
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toContainText("Expired");
  await page.goto("/revenue?range=12m");
  await expect(page.getByRole("row", { name: /\$290\.00/ })).toBeVisible();

  // Reconnect: a key missing scopes is refused and says which.
  await openConnection(page, "Studio Stripe");
  await expect(conn.getByRole("button", { name: "Disconnect" })).toHaveCount(0);
  await conn.getByRole("button", { name: "Reconnect" }).click();
  const keyForm = conn.locator("form").filter({ has: page.getByRole("textbox", { name: "Use a key" }) });
  await keyForm.getByRole("textbox", { name: "Use a key" }).fill("rk_live_mock_noscope");
  await keyForm.getByRole("button", { name: "Save" }).click();
  const checks = conn.getByRole("list", { name: "Use a key" });
  await expect(checks.getByRole("listitem").filter({ hasText: "Charges" })).toBeVisible();
  await page.goto("/settings/sources");
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toContainText("Expired");

  // A bad key is rejected outright.
  await openConnection(page, "Studio Stripe");
  await conn.getByRole("button", { name: "Reconnect" }).click();
  await keyForm.getByRole("textbox", { name: "Use a key" }).fill("rk_live_nope");
  await keyForm.getByRole("button", { name: "Save" }).click();
  await expect(conn.getByRole("alert")).toHaveText("Key rejected");

  // The right key brings the source back: Syncing, then Connected, same row.
  await keyForm.getByRole("textbox", { name: "Use a key" }).fill("rk_live_mock_full");
  await keyForm.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Connected");
  await waitForConnected(page, "Studio Stripe");
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toHaveCount(1);

  // No sale was counted twice by the second backfill.
  await page.goto("/revenue?range=12m");
  await expect(page.getByRole("row", { name: /\$290\.00/ })).toHaveCount(1);
  await expect(page.getByRole("row", { name: /\$54\.00/ })).toHaveCount(1);
});
