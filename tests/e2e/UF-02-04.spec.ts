import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { openConnection, revenueCatPurchase, revenueCatWebhook, waitForConnected } from "./sources";

/**
 * UF-02 and UF-04 through OAuth, against the mocks' Stripe App and RevenueCat
 * client (consent is automatic there). The tokens are read-only; RevenueCat's
 * first one expires at once, so the refresh and its rotation run too.
 */

test("UF-02 Connect Stripe: consent, back in the app, Syncing, then Connected", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf02"), "Studio", "USD");
  await page.goto("/settings/sources?connect=1");
  const drawer = page.getByRole("dialog", { name: "Connect" });
  await drawer.getByRole("tab", { name: "Stripe" }).click();
  await drawer.getByRole("link", { name: "Connect Stripe" }).click();

  // Back from Stripe's consent screen: the new connection, said Connected.
  await expect(page).toHaveURL(/\/settings\/sources\?connection=.*connected=1/);
  await expect(page.getByRole("status").filter({ hasText: "Connected" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Studio Stripe" })).toBeVisible();
  await waitForConnected(page, "Studio Stripe");

  // The backfill read the account's history with the app's token.
  await page.goto("/revenue?range=12m");
  await expect(page.getByRole("table").getByRole("row", { name: /\$290\.00/ })).toBeVisible();

  // Reconnect goes through consent again and keeps the one connection.
  await openConnection(page, "Studio Stripe");
  await page.getByRole("dialog", { name: "Studio Stripe" }).getByRole("button", { name: "Reconnect" }).click();
  await page.getByRole("dialog", { name: "Studio Stripe" }).getByRole("link", { name: "Connect Stripe" }).click();
  await expect(page).toHaveURL(/connected=1/);
  await waitForConnected(page, "Studio Stripe");
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toHaveCount(1);

  // A state that doesn't match is refused: back to Connect, nothing new.
  await page.goto("/api/oauth/stripe/callback?code=ac_forged&state=forged");
  await expect(page).toHaveURL(/connect=stripe&error=state/);
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toHaveCount(1);
});

test("UF-04 Connect RevenueCat: consent, pick projects, URL and header to copy, events arriving", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf04"), "Studio", "USD");
  await page.goto("/settings/sources?connect=1");
  const drawer = page.getByRole("dialog", { name: "Connect" });
  await drawer.getByRole("tab", { name: "RevenueCat" }).click();
  await drawer.getByRole("link", { name: "Connect RevenueCat" }).click();

  // The projects the consent covers, all picked.
  const pick = page.getByRole("dialog", { name: "Projects" });
  await expect(pick).toBeVisible();
  await expect(pick.getByRole("checkbox", { name: "Habit Apps" })).toBeChecked();
  await pick.getByRole("button", { name: "Connect" }).click();

  await expect(page).toHaveURL(/connection=.*connected=1/);
  await expect(page.getByRole("status").filter({ hasText: "Connected" })).toBeVisible();
  const conn = page.getByRole("dialog", { name: "Habit Apps" });
  await expect(conn).toBeVisible();
  // Read-only scopes can't create the webhook: URL and header to paste into RevenueCat.
  await expect(conn.getByLabel("URL")).toContainText("/api/webhooks/revenuecat/");
  await expect(conn.getByLabel("Authorization")).toContainText("Bearer ");
  await waitForConnected(page, "Habit Apps");

  // Apps listed as sources, history backfilled.
  await openConnection(page, "Habit Apps");
  await expect(page.getByRole("dialog", { name: "Habit Apps" }).getByRole("combobox", { name: "Project · Habit", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Habit Apps" }).getByRole("combobox", { name: "Project · Habit Web", exact: true })).toBeVisible();
  await page.goto("/revenue?range=12m");
  await expect(page.getByRole("table").getByRole("row", { name: /\$4\.99/ }).first()).toBeVisible();

  // Events arriving: a purchase posted with the header lands in Revenue.
  const hook = await revenueCatWebhook(page);
  const res = await page.request.post(hook.url, { headers: { authorization: hook.header }, data: revenueCatPurchase(`evt_oauth_${Date.now()}`, 12.34, Date.now() - 60_000) });
  expect(res.status()).toBe(200);
  await page.goto("/revenue?range=7d");
  await expect(page.getByRole("table").getByRole("row", { name: /\$12\.34/ })).toBeVisible();
});
