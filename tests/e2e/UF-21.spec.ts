import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, waitForConnected } from "./sources";

/**
 * UF-21 Inspect a transaction: row → drawer with gross, fees, tax, net, the
 * source link and the project; reassign it or add a note.
 */
test("UF-21 the drawer shows the money lines and saves a new project and a note", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf21"), "Studio");
  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");

  await page.goto("/revenue?range=12m");
  const table = page.getByRole("table");
  await table.getByRole("row", { name: /\$290\.00/ }).click();
  const drawer = page.getByRole("dialog", { name: "$290.00" });
  await expect(drawer).toBeVisible();
  await expect(page).toHaveURL(/entry=/);

  // The money lines, in the entry's currency.
  const lines = drawer.getByRole("definition");
  for (const [label, value] of [
    ["Gross volume", "$290.00"],
    ["Fees", "$8.71"],
    ["Tax", "$0.00"],
    ["Net volume", "$281.29"],
  ]) {
    await expect(drawer.getByRole("term").filter({ hasText: new RegExp(`^${label}$`) })).toBeVisible();
    await expect(lines.filter({ hasText: new RegExp(`^\\${value}$`) })).toHaveCount(1);
  }
  await expect(drawer.getByText("Net volume EUR")).toBeVisible(); // converted at the daily rate (base currency EUR)
  await expect(drawer.getByText("Succeeded")).toBeVisible();

  // The source is a link to the charge in Stripe's dashboard.
  const link = drawer.getByRole("link", { name: "Stripe" });
  await expect(link).toHaveAttribute("href", "https://dashboard.stripe.com/payments/ch_3");
  await expect(link).toHaveAttribute("target", "_blank");

  // Reassign to another project: toast, then the row shows it.
  const project = drawer.getByRole("combobox", { name: "Project" });
  await expect(project).toHaveValue(/.+/);
  await project.selectOption({ label: "Habit" });
  await drawer.getByRole("button", { name: "Assign" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(table.getByRole("row", { name: /\$290\.00.*Habit/ })).toBeVisible();

  // A note is kept with the entry.
  await drawer.getByRole("textbox", { name: "Note" }).fill("Yearly plan, invoiced to Acme");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.reload();
  await expect(drawer.getByRole("textbox", { name: "Note" })).toHaveValue("Yearly plan, invoiced to Acme");
  await expect(drawer.getByRole("combobox", { name: "Project" })).toHaveValue(/.+/);
  await expect(table.getByRole("row", { name: /\$290\.00.*Habit/ })).toBeVisible();

  // Close goes back to the list without the entry parameter.
  await drawer.getByRole("link", { name: "Close" }).click();
  await expect(page).not.toHaveURL(/entry=/);
  await expect(drawer).toHaveCount(0);

  // A RevenueCat row has no dashboard link, only its store.
  await table.getByRole("row", { name: /\$4\.99 USD.*Renewal · habit_monthly/ }).click();
  const rc = page.getByRole("dialog", { name: "$4.99" });
  await expect(rc).toBeVisible();
  await expect(rc.getByText("App Store", { exact: true })).toBeVisible();
  await expect(rc.getByRole("link", { name: "App Store" })).toHaveCount(0);
});
