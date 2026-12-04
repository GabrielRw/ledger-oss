import { expect, test } from "@playwright/test";
import { quietStudio } from "./studio";

/** UF-09 Create project: Projects → New → name, icon, start date → an empty project. */
test("UF-09 a new project starts empty, with its icon and start date", async ({ page }) => {
  const studio = await quietStudio(page, "uf09");

  await page.goto("/projects");
  await page.getByRole("link", { name: "New" }).click();
  const drawer = page.getByRole("dialog", { name: "New" });
  await drawer.getByLabel("Name").fill("Focus");
  await drawer.getByRole("radio", { name: "success" }).check();
  await expect(drawer.getByRole("group", { name: "Start" }).getByRole("textbox", { name: "Start YYYY" })).toHaveValue(studio.today.slice(0, 4));
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");

  // Its page: title, overview cards, the four tabs, nothing in them yet.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: "Focus" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Net volume" })).toBeVisible();
  for (const tab of ["Transactions", "Expenses", "Split", "Settings"]) await expect(page.getByRole("tab", { name: tab })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("—");
  await page.getByRole("tab", { name: "Split" }).click();
  await expect(page.getByRole("row", { name: "You — $0.00 —" })).toBeVisible();

  // Listed with the projects RevenueCat suggested; the whole split is the owner's.
  await page.goto("/projects");
  await expect(page.getByRole("row", { name: "Focus $0.00 $0.00 $0.00 You 100" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Habit Web/ })).toBeVisible();

  // Settings keep what was set.
  await page.getByRole("row", { name: /Focus/ }).click();
  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Focus");
  await expect(page.getByRole("radio", { name: "success" })).toBeChecked();
  await expect(page.getByRole("group", { name: "Start" }).getByRole("textbox", { name: "Start DD" })).toHaveValue(studio.today.slice(8, 10));
});
