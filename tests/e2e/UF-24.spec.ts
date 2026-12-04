import { expect, test, type Page } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { shortDate } from "./expenses";
import { connectWithKey, waitForConnected } from "./sources";

/**
 * UF-24 Import CSV: Import → upload bank CSV → map columns → preview →
 * rules (vendor to project and category) → Import → expenses added, rules saved.
 *
 * The file is a French bank export: semicolons, comma decimals, DD/MM/YYYY,
 * separate debit and credit columns, and the same direct debit twice.
 */
const HEADER = "Date;Libellé;Débit euros;Crédit euros";
const SEPTEMBER = [HEADER, "02/10/2026;PRLV OVH SAS;6,99;", "02/10/2026;PRLV OVH SAS;6,99;", "01/10/2026;VIR STRIPE PAYOUT;;120,00", "30/09/2026;CB FIGMA SAN FRANCISCO;15,00;", "28/09/2026;CB NOTION LABS;8,00;"];

const row = (page: Page, vendor: string) => page.getByRole("row").filter({ has: page.getByRole("cell", { name: vendor, exact: true }) });

async function upload(page: Page, name: string, lines: string[], encoding: BufferEncoding = "utf8") {
  await page.goto("/expenses/import");
  await page.getByLabel("CSV").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(lines.join("\r\n") + "\r\n", encoding) });
}

test("UF-24 a bank CSV becomes expenses, with rules for next time and nothing imported twice", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf24"), "Studio", "EUR");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");

  await upload(page, "releve-septembre.csv", SEPTEMBER);

  // Columns are guessed from the header and the cells.
  await expect(page.getByLabel("Date", { exact: true }).locator("option:checked")).toHaveText("Date");
  await expect(page.getByRole("combobox", { name: "Date DD / MM / YYYY" })).toBeVisible();
  await expect(page.getByLabel("Amount", { exact: true }).locator("option:checked")).toHaveText("Débit euros − Crédit euros");
  await expect(page.getByRole("combobox", { name: "Amount 1 234,56" })).toBeVisible();
  await expect(page.getByLabel("Vendor", { exact: true }).locator("option:checked")).toHaveText("Libellé");

  // Preview: money out is checked, the payout coming in isn't.
  const preview = page.getByRole("table");
  await expect(preview.getByRole("row")).toHaveCount(6);
  await expect(row(page, "CB FIGMA SAN FRANCISCO")).toContainText("€15.00");
  await expect(row(page, "CB FIGMA SAN FRANCISCO")).toContainText(shortDate("2026-09-30"));
  await expect(row(page, "VIR STRIPE PAYOUT").getByRole("checkbox", { name: "Select row" })).not.toBeChecked();
  await expect(row(page, "PRLV OVH SAS")).toHaveCount(2);

  // Rules: Figma → Habit, Design; OVH → Shared, Hosting (its twin follows). Notion stays Unassigned.
  const figma = row(page, "CB FIGMA SAN FRANCISCO");
  await figma.getByRole("combobox", { name: "Project · CB FIGMA SAN FRANCISCO" }).selectOption({ label: "Habit" });
  await figma.getByRole("textbox", { name: "Category · CB FIGMA SAN FRANCISCO" }).fill("Design");
  await figma.getByRole("checkbox", { name: "Always · CB FIGMA SAN FRANCISCO" }).check();
  const ovh = row(page, "PRLV OVH SAS").first();
  await ovh.getByRole("combobox", { name: "Project · PRLV OVH SAS" }).selectOption({ label: "Shared" });
  await ovh.getByRole("textbox", { name: "Category · PRLV OVH SAS" }).fill("Hosting");
  await ovh.getByRole("checkbox", { name: "Always · PRLV OVH SAS" }).check();
  await expect(row(page, "PRLV OVH SAS").nth(1).getByRole("combobox")).toHaveValue("shared");
  await expect(row(page, "PRLV OVH SAS").nth(1).getByRole("textbox")).toHaveValue("Hosting");

  await page.getByRole("button", { name: "Import" }).click();
  await expect(page).toHaveURL(/\/expenses$/);
  await expect(page.getByRole("row", { name: /Select row €15\.00 Design Habit Studio CB FIGMA SAN FRANCISCO/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Select row €6\.99 Hosting Shared Studio PRLV OVH SAS/ })).toHaveCount(2);
  await expect(page.getByRole("row", { name: /Select row €8\.00 — — Studio CB NOTION LABS/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /STRIPE PAYOUT/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Select row/ })).toHaveCount(4);

  // The rules are saved.
  await page.goto("/expenses/rules");
  await expect(page.getByRole("row", { name: "cb figma san francisco Habit Design" })).toBeVisible();
  await expect(page.getByRole("row", { name: "prlv ovh sas Shared Hosting" })).toBeVisible();

  // The same file again, saved by another program in Windows-1252: nothing new to import.
  await upload(page, "releve-septembre-ansi.csv", SEPTEMBER, "latin1");
  await expect(page.getByLabel("Amount", { exact: true }).locator("option:checked")).toHaveText("Débit euros − Crédit euros");
  await expect(preview.getByRole("row")).toHaveCount(6);
  await expect(page.getByRole("checkbox", { name: "Select row", checked: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import" })).toBeDisabled();

  // October's export overlaps September's: only the new row comes in, and the rule places it.
  await upload(page, "releve-octobre.csv", [HEADER, "09/10/2026;CB FIGMA SAN FRANCISCO;15,00;", ...SEPTEMBER.slice(1, 3)]);
  await expect(page.getByRole("checkbox", { name: "Select row", checked: true })).toHaveCount(1);
  const october = row(page, "CB FIGMA SAN FRANCISCO");
  await expect(october.getByRole("combobox")).toHaveValue(/^[0-9a-f-]{36}$/);
  await expect(october.getByRole("combobox").locator("option:checked")).toHaveText("Habit");
  await expect(october.getByRole("textbox")).toHaveValue("Design");
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page).toHaveURL(/\/expenses$/);
  await expect(page.getByRole("row", { name: /Select row/ })).toHaveCount(5);
  await expect(page.getByRole("row", { name: /CB FIGMA SAN FRANCISCO/ })).toHaveCount(2);

  // What stayed Unassigned gets a project from the bulk bar.
  await page.goto("/expenses?tab=unassigned");
  await expect(page.getByRole("row", { name: /Select row/ })).toHaveCount(1);
  await page.getByRole("row", { name: /CB NOTION LABS/ }).getByRole("checkbox", { name: "Select row" }).check();
  const bulk = page.getByRole("form", { name: "1 selected" });
  await bulk.getByRole("combobox", { name: "Project" }).selectOption({ label: "Habit Web" });
  await bulk.getByRole("button", { name: "Assign" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByRole("row", { name: /CB NOTION LABS/ })).toHaveCount(0);
  await page.goto("/expenses");
  await expect(page.getByRole("row", { name: /€8\.00 — Habit Web Studio CB NOTION LABS/ })).toBeVisible();
});
