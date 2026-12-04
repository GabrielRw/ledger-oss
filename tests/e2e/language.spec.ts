import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";

/** Settings → Workspace → Language: the whole app, its formats and its emails, in French, and back. */
test("Language: Français turns the app into French, English turns it back", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("lang"));

  await page.goto("/settings/workspace");
  const english = page.getByRole("form", { name: "Language" });
  await english.getByLabel("Language").selectOption("fr-FR");
  await english.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("link", { name: "Accueil" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Espace de travail" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await page.goto("/");
  await expect(page).toHaveTitle("Ledger");
  await expect(page.getByText("Votre aperçu")).toBeVisible();
  await expect(page.getByRole("article", { name: "Volume brut", exact: true })).toBeVisible();
  await page.goto("/expenses");
  await expect(page).toHaveTitle("Dépenses · Ledger");

  await page.goto("/settings/workspace");
  const french = page.getByRole("form", { name: "Langue" });
  await french.getByLabel("Langue").selectOption("en-US");
  await french.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("link", { name: "Home" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
