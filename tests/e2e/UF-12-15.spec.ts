import { expect, test, type Page } from "@playwright/test";
import { addExpense, monthsBefore } from "./expenses";
import { noonOn, quietStudio, sale, type Studio } from "./studio";

/**
 * UF-12 to UF-15, one project's Split from first partner to a changed rule.
 * Data: Habit sold $100 last month and $40 this month, no fees, no expenses.
 */
test.describe.serial("Split", () => {
  let page: Page;
  let studio: Studio;
  let habit = "";
  let sam = "";

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    studio = await quietStudio(page, "split");
    await sale(page.request, studio, 100, noonOn(studio.lastMonth, 10));
    await sale(page.request, studio, 40, Date.now() - 60_000);
    await page.goto("/projects");
    await page.getByRole("row", { name: /^Habit \$/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Habit" })).toBeVisible();
    habit = page.url().split("?")[0] as string;
  });

  test.afterAll(async () => {
    await page.close();
  });

  test("UF-12 Add partner: a name and an optional email, listed at $0", async () => {
    await page.goto(`${habit}?tab=split`);
    await expect(page.getByRole("row", { name: "You — $40.00 —" })).toBeVisible();
    await page.getByRole("link", { name: "Add partner" }).click();
    const drawer = page.getByRole("dialog", { name: "Add partner" });
    await drawer.getByLabel("Name").fill("Sam");
    await drawer.getByLabel("Email").fill("sam@example.com");
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    await expect(page.getByRole("row", { name: "Sam — $0.00 $0.00" })).toBeVisible();
  });

  test("UF-13 Percent split: 50% of profit from last month; the owner keeps the rest", async () => {
    await page.getByRole("row", { name: /^Sam / }).click();
    const drawer = page.getByRole("dialog", { name: "Sam" });
    await expect(drawer).toBeVisible();
    await expect(page).toHaveURL(/partner=/);
    sam = new URL(page.url()).searchParams.get("partner") ?? "";
    expect(sam).toMatch(/^[0-9a-f-]{36}$/);
    await expect(drawer.getByRole("radio", { name: "Percent" })).toBeChecked();
    await drawer.getByLabel("Basis").selectOption({ label: "Profit" });
    await drawer.getByRole("textbox", { name: "Percent" }).fill("50");
    await expect(drawer.getByText("This month")).toBeVisible();
    await expect(drawer).toContainText("$20.00");
    await drawer.getByLabel("Effective from").selectOption(studio.lastMonth);
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    // This month: half of $40. Owed: half of last month's $100 plus this month's $20.
    await expect(page.getByRole("row", { name: "Sam distributable * 50% $20.00 $70.00" })).toBeVisible();
    await expect(page.getByRole("row", { name: "You — $20.00 —" })).toBeVisible();
    await page.goto("/projects");
    await expect(page.getByRole("row", { name: /^Habit \$.* You 50 · Sam 50$/ })).toBeVisible();
  });

  test("UF-14 Formula split: chips, a preset, live preview, a 12-month test, a new version", async () => {
    await page.goto(`${habit}?tab=split&partner=${sam}`);
    const drawer = page.getByRole("dialog", { name: "Sam" });
    await drawer.getByRole("radio", { name: "Formula" }).check();
    const formula = drawer.getByRole("textbox", { name: "Formula" });

    // A preset fills the field; the preview follows.
    await drawer.getByRole("combobox", { name: "Rule" }).selectOption({ label: "Capped" });
    await expect(formula).toHaveValue("min(distributable * 50%, 2000)");
    await expect(drawer).toContainText("$20.00");

    // Typed with a chip: an unknown name is caught before saving.
    await formula.fill("");
    await drawer.getByRole("group", { name: "Formula" }).getByRole("button", { name: "distributable", exact: true }).click();
    await formula.press("End");
    await formula.pressSequentially(" * 30% + bonus");
    await expect(drawer.getByRole("alert")).toHaveText("Unknown name");
    await expect(drawer.getByRole("button", { name: "Save" })).toBeDisabled();
    await formula.fill("distributable * 30%");
    await expect(drawer.getByRole("alert")).toHaveCount(0);
    await expect(drawer).toContainText("$12.00");

    // Test: the rule over the months so far.
    await drawer.getByRole("button", { name: "Test" }).click();
    const test12 = drawer.getByRole("table");
    await expect(test12.getByRole("row", { name: /\$100\.00 \$30\.00/ })).toBeVisible();
    await expect(test12.getByRole("row", { name: /\$40\.00 \$12\.00/ })).toBeVisible();

    await drawer.getByLabel("Effective from").selectOption(studio.thisMonth);
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    // A new version from this month: last month keeps 50%, this month is 30% of $40.
    await expect(page.getByRole("row", { name: "Sam distributable * 30% $12.00 $62.00" })).toBeVisible();
    await expect(page.getByRole("row", { name: "You — $28.00 —" })).toBeVisible();
  });

  test("UF-15 Change a split: a new Effective from; past months keep the old rule", async () => {
    await page.goto(`${habit}?tab=split&partner=${sam}`);
    const drawer = page.getByRole("dialog", { name: "Sam" });
    await expect(drawer.getByRole("textbox", { name: "Formula" })).toHaveValue("distributable * 30%");
    await drawer.getByRole("radio", { name: "Percent" }).check();
    await drawer.getByRole("textbox", { name: "Percent" }).fill("40");
    const next = monthsBefore(`${studio.thisMonth}-01`, -1).slice(0, 7);
    await drawer.getByLabel("Effective from").selectOption(next);
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    // Nothing changes until next month.
    await expect(page.getByRole("row", { name: "Sam distributable * 30% $12.00 $62.00" })).toBeVisible();

    // Last month's statement still shows the rule it ran with.
    const pdf = await page.request.get(`/api/statements/pdf?partner=${sam}&month=${studio.lastMonth}`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    const text = (await pdf.body()).toString("latin1");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("(distributable * 50%)");
    expect(text).toContain("($50.00)");
    const now = (await (await page.request.get(`/api/statements/pdf?partner=${sam}&month=${studio.thisMonth}`)).body()).toString("latin1");
    expect(now).toContain("(distributable * 30%)");
  });

  test("Split by month: each month and the range's total, with every person's share", async () => {
    const short = (month: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T00:00:00Z`));
    await page.goto(`${habit}?tab=split&range=all`);
    const table = page.getByRole("table").filter({ hasText: "PERIOD" });
    await expect(table.getByRole("columnheader")).toHaveText(["", "What Habit made", "Where the profit goes", "PERIOD", "GROSS", "NET", "PROFIT", "SAM", "YOU KEEP", ""]);
    await expect(table.getByRole("row", { name: /^All time \$140\.00 \$140\.00 \$140\.00 \$62\.00 \$78\.00 Sam 44% · You 56%$/ })).toBeVisible();
    await expect(table.getByRole("row", { name: new RegExp(`^${short(studio.thisMonth)} \\$40\\.00 \\$40\\.00 \\$40\\.00 \\$12\\.00 \\$28\\.00 Sam 30% · You 70%$`) })).toBeVisible();
    const last = table.getByRole("row", { name: new RegExp(`^${short(studio.lastMonth)} \\$100\\.00 \\$100\\.00 \\$100\\.00 \\$50\\.00 \\$50\\.00`) });
    await expect(last).toBeVisible();

    // A month opens as steps, from what customers paid to what you keep.
    await last.click();
    const steps = page.getByRole("dialog", { name: new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${studio.lastMonth}-15T00:00:00Z`)) });
    await expect(steps.getByRole("term")).toHaveText(["Customers paid", "You receive (net)", "Profit", "Sam, 50% of profit", "You keep"]);
    await expect(steps.getByRole("definition")).toHaveText(["$100.00", "$100.00", "$100.00", "−$50.00", "$50.00"]);

    // A shorter range keeps whole months: this month only.
    await page.goto(`${habit}?tab=split&range=mtd`);
    await expect(table.getByRole("row")).toHaveCount(4); // two header rows, total, this month

    // An expense before the first sale moves the project's start back: the split counts it, as the cards do.
    const before = monthsBefore(`${studio.lastMonth}-01`, 2).slice(0, 7);
    await addExpense(page, { amount: "10", vendor: "Launch ads", project: "Habit", date: `${before}-05` });
    await page.goto(`${habit}?tab=split&range=all`);
    await expect(table.getByRole("row", { name: new RegExp(`^${short(before)} \\$0\\.00 \\$0\\.00 −\\$10\\.00`) })).toBeVisible();
  });

  test("Partner cards: To pay a partner for the period, and what they keep after their own rate", async () => {
    // This month Sam's 30% formula gives $12.00 of the $40.00 sale.
    await page.goto(`${habit}?range=mtd`);
    const card = (name: string) => page.getByRole("article", { name, exact: true });
    await expect(card("To pay Sam")).toContainText("$12.00");
    await expect(card("Sam keeps")).toHaveCount(0); // no rate yet

    await page.goto(`/settings/partners?partner=${sam}`);
    const drawer = page.getByRole("dialog", { name: "Sam" });
    await drawer.getByLabel("Rate").fill("25");
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

    await page.goto(`${habit}?range=mtd`);
    await expect(card("To pay Sam")).toContainText("$12.00");
    await expect(card("Sam keeps")).toContainText("$9.00"); // $12.00 × (1 − 25%)

    // Home without a project: the same cards, for everything Sam is part of.
    await page.goto("/?range=mtd");
    await expect(card("To pay Sam")).toContainText("$12.00");
    await expect(card("Sam keeps")).toContainText("$9.00");
  });
});
