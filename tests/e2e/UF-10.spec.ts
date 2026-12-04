import { expect, test } from "@playwright/test";
import { quietStudio, sale } from "./studio";

/** UF-10 Map sources: Project → Settings → Sources → add an app → new entries land in the project. */
test("UF-10 an app mapped from a project's settings brings its entries with it", async ({ page, request }) => {
  const studio = await quietStudio(page, "uf10");
  await sale(request, studio, 12, Date.now() - 120_000, "web");

  await page.goto("/projects?new=1");
  await page.getByRole("dialog", { name: "New" }).getByLabel("Name").fill("Focus");
  await page.getByRole("dialog", { name: "New" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Focus" })).toBeVisible();
  const focus = page.url();

  await page.getByRole("tab", { name: "Settings" }).click();
  const sources = page.getByRole("region", { name: "Sources" });
  await expect(sources).toContainText("—");
  await sources.getByLabel("Add").selectOption({ label: "RevenueCat · Habit Web" });
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(sources.getByRole("combobox", { name: "Project · Habit Web" })).toHaveValue(/^[0-9a-f-]{36}$/);

  // The sale it already had moved with it, and a new one lands there too.
  await sale(request, studio, 25, Date.now() - 60_000, "web");
  await page.goto(focus);
  await expect(page.getByRole("row", { name: /\$12\.00.*Succeeded.*Focus/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /\$25\.00.*Succeeded.*Focus/ })).toBeVisible();
  await expect(page.getByRole("article", { name: "Net volume" })).toContainText("$37.00");
  await page.goto("/projects");
  await expect(page.getByRole("row", { name: /Habit Web \$0\.00 \$0\.00 \$0\.00/ })).toBeVisible();
});
