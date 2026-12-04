import { expect, test } from "@playwright/test";
import { setPassword } from "../../scripts/set-password";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";

/**
 * Password sign-in: the owner sets one with `npm run set-password`, then signs
 * in without any email. A wrong one is refused on the Password field; leaving
 * it empty still emails a link (covered by every other flow).
 */
test("password sign-in: wrong password refused, right one lands on Home", async ({ page }) => {
  const email = uniqueEmail("password");
  await signUpWithWorkspace(page, email, "Studio");
  await setPassword(process.env.DATABASE_URL ?? "postgres://ledger:ledger@localhost:5432/ledger_test", email, "correct horse battery");
  await page.context().clearCookies();

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Wrong email or password")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
});
