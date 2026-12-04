import { expect, test, type Page } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";

/** The S3 sidebar: an aside named after its section (Revenue, Expenses, Settings). */
const sidebarOf = (page: Page) => page.getByRole("complementary", { name: /^(Revenue|Expenses|Settings)$/ });

/**
 * Milestone 0: the empty shell laid out like S3 — top bar, nav pills,
 * sidebar on Revenue, Expenses and Settings only, page titles, tabs, table headers.
 */

test.describe("app shell", () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await signUpWithWorkspace(page, uniqueEmail("shell"), "Studio");
  });

  test.afterAll(async () => {
    await page.close();
  });

  test("top bar and nav pills", async () => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Studio/ })).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Search" })).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Primary" });
    for (const label of ["Home", "Revenue", "Expenses", "Projects", "Payouts", "Reports"]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");

    // "/" focuses Search (⌘K is the same handler).
    await page.keyboard.press("/");
    await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();
  });

  test("Home: Today, rail and Your overview with six cards", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Your overview" })).toBeVisible();
    await expect(page.getByText("Owed")).toBeVisible();
    await expect(page.getByRole("link", { name: "View" }).first()).toBeVisible();
    for (const title of ["Gross volume", "Net volume", "Profit", "Expenses", "Your take", "MRR"]) {
      await expect(page.getByRole("heading", { level: 3, name: title })).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Add" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(sidebarOf(page)).toHaveCount(0); // no sidebar on Home
  });

  test("Revenue: sidebar, tabs and table header like S3", async () => {
    await page.goto("/revenue");
    const sidebar = page.getByRole("complementary", { name: "Revenue" });
    await expect(sidebar.getByRole("heading", { name: "Revenue" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Transactions" })).toHaveAttribute("aria-current", "page");
    await expect(sidebar.getByRole("link", { name: "Subscriptions" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Unmapped" })).toBeVisible();

    await expect(page.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
    const tabs = page.getByRole("tablist");
    for (const t of ["Succeeded", "Refunded", "Disputed", "All"]) {
      await expect(tabs.getByRole("tab", { name: t, exact: true })).toBeVisible();
    }
    await expect(tabs.getByRole("tab", { name: "Succeeded" })).toHaveAttribute("aria-selected", "true");

    for (const h of ["AMOUNT", "STATUS", "PROJECT", "SOURCE", "DESCRIPTION", "DATE"]) {
      await expect(page.getByRole("columnheader", { name: h })).toBeVisible();
    }

    await page.getByRole("tab", { name: "Refunded" }).click();
    await expect(page).toHaveURL(/tab=refunded/);
    await expect(page.getByRole("tab", { name: "Refunded" })).toHaveAttribute("aria-selected", "true");

    await page.getByRole("link", { name: "Unmapped" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Unmapped" })).toBeVisible();
  });

  test("Expenses, Projects, Payouts, Reports", async () => {
    await page.goto("/expenses");
    await expect(page.getByRole("complementary", { name: "Expenses" }).getByRole("heading", { name: "Expenses" })).toBeVisible();
    for (const t of ["All", "Shared", "Unassigned"]) {
      await expect(page.getByRole("tab", { name: t, exact: true })).toBeVisible();
    }
    for (const h of ["AMOUNT", "CATEGORY", "PROJECT", "PAID BY", "VENDOR", "DATE"]) {
      await expect(page.getByRole("columnheader", { name: h })).toBeVisible();
    }

    await page.goto("/projects");
    await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
    await expect(sidebarOf(page)).toHaveCount(0);
    for (const h of ["NAME", "MRR", "NET", "PROFIT", "SPLIT"]) {
      await expect(page.getByRole("columnheader", { name: h })).toBeVisible();
    }

    await page.goto("/payouts");
    await expect(page.getByRole("heading", { level: 1, name: "Payouts" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Record" }).first()).toBeVisible();
    await expect(page.getByRole("table")).toContainText("No payouts"); // two words and a button
    for (const t of ["Due", "Paid", "All"]) {
      await expect(page.getByRole("tab", { name: t, exact: true })).toBeVisible();
    }

    await page.goto("/reports");
    await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  });

  test("Settings: sidebar pages and Workspace save", async () => {
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/settings\/sources$/);
    const sidebar = page.getByRole("complementary", { name: "Settings" });
    for (const item of ["Sources", "Workspace", "Partners", "Rules", "Security", "Data"]) {
      await expect(sidebar.getByRole("link", { name: item })).toBeVisible();
    }

    await sidebar.getByRole("link", { name: "Workspace" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Workspace" })).toBeVisible();
    await expect(page.getByLabel("Name")).toHaveValue("Studio");
    await expect(page.getByLabel("Currency")).toHaveValue("EUR");
    await expect(page.getByLabel("Timezone")).toHaveValue("Europe/Paris");

    await page.getByLabel("Name").fill("Studio Two");
    await page.getByRole("button", { name: "Save" }).first().click(); // the second Save is Status (micro mode)
    await expect(page.getByRole("status")).toHaveText("Saved");
    await expect(page.getByRole("button", { name: /Studio Two/ })).toBeVisible();
  });
});
