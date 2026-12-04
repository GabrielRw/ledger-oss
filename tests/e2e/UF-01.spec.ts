import { expect, test } from "@playwright/test";
import { fetchMagicLink, uniqueEmail } from "./helpers";

/**
 * UF-01 Sign up: Email → magic link → name workspace → base currency, timezone → Empty workspace.
 */
test("UF-01 sign up with a magic link and create the workspace", async ({ page }) => {
  const email = uniqueEmail("uf01");

  // Signed-out visitors land on sign-in.
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();

  // Email → "Link sent".
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Link sent")).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // The link in Mailpit signs the new user in and asks for a workspace.
  const link = await fetchMagicLink(email);
  expect(link).toContain("/api/auth/magic-link/verify");
  await page.goto(link);
  await expect(page).toHaveURL(/\/onboarding\/workspace$/);
  await expect(page.getByRole("heading", { level: 1, name: "Workspace" })).toBeVisible();

  // Name, currency, timezone → empty workspace on Home.
  await page.getByLabel("Name").fill("Studio");
  await page.getByLabel("Currency").selectOption("EUR");
  await page.getByLabel("Timezone").selectOption("Europe/Paris");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Studio/ })).toBeVisible();

  // Empty workspace: values show "—", never $0.00.
  await expect(page.getByText("$0.00")).toHaveCount(0);
  await expect(page.getByText("—").first()).toBeVisible();

  // A second visit to the workspace step goes straight back Home.
  await page.goto("/onboarding/workspace");
  await expect(page).toHaveURL(/\/$/);

  // Sign out from the avatar menu returns to sign-in, and Home is gated again.
  await page.getByRole("button", { name: email }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("UF-01 a used or expired link shows Link expired", async ({ page }) => {
  await page.goto("/api/auth/magic-link/verify?token=not-a-real-token&callbackURL=%2F&errorCallbackURL=%2Fsign-in");
  await expect(page).toHaveURL(/\/sign-in\?error=/);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Link expired.");
});
