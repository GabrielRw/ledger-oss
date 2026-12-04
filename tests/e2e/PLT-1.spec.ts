import { expect, test, type Page } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, openConnection, waitForConnected } from "./sources";

/**
 * PLT-1 Passkeys: add one in Settings → Security, use it for the re-auth step
 * (no email), sign in with it, delete it. Chromium's virtual authenticator
 * stands in for Touch ID: it answers every request with user verification.
 */

async function virtualAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

test("PLT-1 passkeys: add, step up without email, sign in, delete", async ({ page }) => {
  const email = uniqueEmail("passkey");
  await signUpWithWorkspace(page, email, "Studio");
  await virtualAuthenticator(page);

  // Settings → Security → Add: the passkey is listed under the device's name.
  await page.goto("/settings/security");
  const keys = page.getByRole("region", { name: "Passkey" });
  const passkey = keys.getByRole("row").filter({ has: page.getByRole("button", { name: "Delete" }) });
  await expect(passkey).toHaveCount(0);
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expect(passkey).toHaveCount(1);
  await expect(passkey.getByRole("cell").first()).toHaveText(/^(Windows|Mac|Linux)$/); // from the user agent

  // Disconnect asks for the re-auth step; the passkey does it on the spot.
  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");
  await openConnection(page, "Studio Stripe");
  await page.getByRole("dialog", { name: "Studio Stripe" }).getByRole("button", { name: "Disconnect" }).click();
  const modal = page.getByRole("dialog", { name: "Disconnect" });
  await modal.getByRole("button", { name: "Disconnect" }).click();
  await expect(modal.getByRole("status")).toHaveText("Link sent");
  await modal.getByRole("button", { name: "Passkey" }).click();
  await expect(page.getByRole("row", { name: /Studio Stripe/ })).toContainText("Expired");

  // Signed out, back in with the passkey alone.
  await page.context().clearCookies();
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByRole("button", { name: "Passkey" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();

  // Delete: it stops working.
  await page.goto("/settings/security");
  await passkey.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog", { name: "Delete" }).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expect(passkey).toHaveCount(0);
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Passkey" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Passkey" })).toHaveText("Passkey failed. Retry");
  await expect(page).toHaveURL(/\/sign-in$/);
});
