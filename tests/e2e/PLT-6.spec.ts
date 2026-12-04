import { expect, test } from "@playwright/test";
import { noonOn, quietStudio, sale } from "./studio";

/**
 * PLT-6 Workspace settings: Basis Earned or Received for a company; closed
 * months keep their numbers through the switch; currency and timezone stay as
 * they are once money and a closed month depend on them.
 * Data: last month an App Store sale of $100 and a web sale of $30, closed;
 * this month an App Store sale of $20 that Apple hasn't paid yet.
 */
test("PLT-6 basis: Received waits for the store's payment, closed months don't move", async ({ page }) => {
  const monthShort = (m: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const monthLabel = (m: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const studio = await quietStudio(page, "basis");
  await sale(page.request, studio, 100, noonOn(studio.lastMonth, 10));
  await sale(page.request, studio, 30, noonOn(studio.lastMonth, 12), "web");
  await sale(page.request, studio, 20, Date.now() - 60_000);

  await page.goto(`/reports?month=${studio.lastMonth}`);
  await page.getByRole("dialog", { name: monthLabel(studio.lastMonth) }).getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("dialog", { name: "Close" }).getByRole("button", { name: "Close" }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Closed" })).toBeVisible();

  // Currency and timezone are fixed now; Basis switches to Received.
  await page.goto("/settings/workspace");
  await expect(page.getByLabel("Currency")).toBeDisabled();
  await expect(page.getByLabel("Timezone")).toBeDisabled();
  const status = page.getByRole("form", { name: "Status" });
  await expect(status.getByRole("radio", { name: "Earned" })).toBeChecked();
  await status.getByRole("radio", { name: "Received" }).check();
  await status.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // The closed month keeps $130; this month's App Store sale waits for Apple.
  const gross = page.getByRole("article", { name: "Gross volume", exact: true });
  await page.goto("/?range=12m");
  await expect(gross).toContainText("$130.00");
  await page.goto("/reports");
  await expect(page.getByRole("row", { name: `${monthShort(studio.lastMonth)} Closed $130.00 $130.00` })).toBeVisible();
  await expect(page.getByRole("row", { name: `${monthShort(studio.thisMonth)} Open $0.00 $0.00` })).toBeVisible();
  await page.goto("/revenue/expected");
  await expect(page.getByRole("row", { name: /^\$20\.00 Expected / })).toBeVisible();
  await expect(page.getByRole("row", { name: /^\$100\.00 / })).toHaveCount(0); // counted in its closed month already

  // Back to Earned: the sale counts on its date again.
  await page.goto("/settings/workspace");
  await status.getByRole("radio", { name: "Earned" }).check();
  await status.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.goto("/?range=12m");
  await expect(gross).toContainText("$150.00");
  await page.goto("/reports");
  await expect(page.getByRole("row", { name: `${monthShort(studio.lastMonth)} Closed $130.00 $130.00` })).toBeVisible();
  await expect(page.getByRole("row", { name: `${monthShort(studio.thisMonth)} Open $20.00 $20.00` })).toBeVisible();
  await page.goto("/revenue/expected");
  await expect(page).toHaveTitle(/404|not found/i);
});
