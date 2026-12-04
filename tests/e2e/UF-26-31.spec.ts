import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PNG } from "./expenses";
import { fetchMagicLink } from "./helpers";
import { noonOn, quietStudio, refund, sale, type Studio } from "./studio";

/**
 * UF-26 to UF-31: last month from open to closed, a late refund, a reopen,
 * Sam's payout, his statement and the accountant's files.
 * Data: last month Habit sold $100 and Habit Web $30; this month Habit sold $40.
 * Sam has 50% of Habit's profit from last month.
 */
test.describe.serial("Month close, payouts, statements", () => {
  let page: Page;
  let studio: Studio;
  let habit = "";
  let habitSale = "";
  const monthLabel = (m: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const monthShort = (m: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    studio = await quietStudio(page, "close");
    habitSale = await sale(page.request, studio, 100, noonOn(studio.lastMonth, 10));
    await sale(page.request, studio, 40, Date.now() - 60_000);

    await page.goto("/projects");
    await page.getByRole("row", { name: /^Habit \$/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Habit" })).toBeVisible();
    habit = page.url().split("?")[0] as string;
    await page.goto(`${habit}?tab=split&add=1`);
    const add = page.getByRole("dialog", { name: "Add partner" });
    await add.getByLabel("Name").fill("Sam");
    await add.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    await page.getByRole("row", { name: /^Sam / }).click();
    const rule = page.getByRole("dialog", { name: "Sam" });
    await rule.getByRole("textbox", { name: "Percent" }).fill("50");
    await rule.getByLabel("Effective from").selectOption(studio.lastMonth);
    await rule.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
  });

  test.afterAll(async () => {
    await page.close();
  });

  test("UF-26 Close month: the checks hold it back until nothing is unmapped and nothing is Over", async () => {
    // A Habit Web sale while its app is mapped to nothing: one unmapped entry last month.
    await page.goto("/projects");
    await page.getByRole("row", { name: /^Habit Web \$/ }).click();
    await page.getByRole("tab", { name: "Settings" }).click();
    await page.getByRole("region", { name: "Sources" }).getByRole("combobox", { name: "Project · Habit Web" }).selectOption("");
    await expect(page.getByRole("status")).toHaveText("Saved");
    await sale(page.request, studio, 30, noonOn(studio.lastMonth, 12), "web");

    // Another partner taking 60% on top of Sam's 50%: Over.
    await page.goto(`${habit}?tab=split&add=1`);
    await page.getByRole("dialog", { name: "Add partner" }).getByLabel("Name").fill("Lee");
    await page.getByRole("dialog", { name: "Add partner" }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    await page.getByRole("row", { name: /^Lee / }).click();
    const lee = page.getByRole("dialog", { name: "Lee" });
    await lee.getByRole("radio", { name: "Formula" }).check();
    await lee.getByRole("textbox", { name: "Formula" }).fill("distributable * 60%");
    await expect(lee.getByText("Over")).toBeVisible();
    await lee.getByLabel("Effective from").selectOption(studio.lastMonth);
    await lee.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    await expect(page.getByRole("row", { name: /^Lee .*Over/ })).toBeVisible();

    await page.goto("/reports");
    const row = page.getByRole("row", { name: new RegExp(`^${monthShort(studio.lastMonth)} Open`) });
    await expect(row).toBeVisible();
    await row.click();
    const month = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    await expect(month.getByRole("link", { name: "1 unmapped" })).toBeVisible();
    await expect(month.getByRole("region", { name: "Close" })).toContainText("Habit");
    await expect(month.getByRole("button", { name: "Close", exact: true })).toBeDisabled();

    // Fix both: assign the sale (UF-11), take Lee down to 40%.
    await page.goto("/revenue/unmapped?range=all");
    await page.getByRole("row", { name: /\$30\.00/ }).getByRole("checkbox", { name: "Select row" }).check();
    await page.getByRole("form", { name: "1 selected" }).getByRole("combobox", { name: "Project" }).selectOption({ label: "Habit Web" });
    await page.getByRole("form", { name: "1 selected" }).getByRole("button", { name: "Assign" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
    await page.goto(`${habit}?tab=split`);
    await page.getByRole("row", { name: /^Lee / }).click();
    await page.getByRole("dialog", { name: "Lee" }).getByRole("textbox", { name: "Formula" }).fill("distributable * 40%");
    await page.getByRole("dialog", { name: "Lee" }).getByLabel("Effective from").selectOption(studio.lastMonth);
    await page.getByRole("dialog", { name: "Lee" }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");

    await page.goto(`/reports?month=${studio.lastMonth}`);
    await expect(month.getByRole("link", { name: /unmapped/ })).toHaveCount(0);
    await month.getByRole("button", { name: "Close", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Close" });
    await expect(confirm).toContainText(monthLabel(studio.lastMonth));
    await confirm.getByRole("button", { name: "Close" }).last().click();
    await expect(page.getByRole("status")).toHaveText("Closed");
    await expect(month.getByText("Closed", { exact: true })).toBeVisible();
    await page.goto("/reports");
    await expect(page.getByRole("row", { name: `${monthShort(studio.lastMonth)} Closed $130.00 $130.00` })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(`^${monthShort(studio.thisMonth)} Open`) })).toBeVisible();

    // Locked: an expense dated in it is refused.
    await page.goto("/expenses?expense=new");
    const drawer = page.getByRole("dialog", { name: "Add" });
    await drawer.getByLabel("Amount", { exact: true }).fill("5");
    await drawer.getByLabel("Vendor").fill("Late");
    await drawer.getByRole("textbox", { name: "Date DD" }).fill("15");
    await drawer.getByRole("textbox", { name: "Date MM" }).fill(studio.lastMonth.slice(5, 7));
    await drawer.getByRole("textbox", { name: "Date YYYY" }).fill(studio.lastMonth.slice(0, 4));
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(drawer.getByRole("textbox", { name: "Date DD" })).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
  });

  test("UF-27 Late refund: it counts in the next open month as an Adjustment; the closed month doesn't move", async () => {
    await refund(page.request, studio, habitSale, 100, noonOn(studio.lastMonth, 10), noonOn(studio.lastMonth, 20));
    await page.goto("/revenue?tab=all&range=all");
    await expect(page.getByRole("row", { name: /−\$100\.00 Adjustment.*Habit/ })).toBeVisible();
    await page.goto("/reports");
    await expect(page.getByRole("row", { name: `${monthShort(studio.lastMonth)} Closed $130.00 $130.00` })).toBeVisible();
    await expect(page.getByRole("row", { name: `${monthShort(studio.thisMonth)} Open −$60.00 −$60.00` })).toBeVisible();
  });

  test("UF-28 Reopen month: a fresh sign-in first, then an audit entry", async () => {
    await page.goto(`/reports?month=${studio.lastMonth}`);
    const month = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    await month.getByRole("button", { name: "Reopen" }).click();
    const confirm = page.getByRole("dialog", { name: "Reopen" });
    await confirm.getByRole("button", { name: "Reopen" }).click();
    await expect(confirm.getByRole("status")).toHaveText("Link sent");

    await page.goto(await fetchMagicLink(studio.email));
    await expect(page).toHaveURL(new RegExp(`/reports\\?month=${studio.lastMonth}&reopen=1`));
    await page.getByRole("dialog", { name: "Reopen" }).getByRole("button", { name: "Reopen" }).click();
    await expect(page.getByRole("status")).toHaveText("Reopened");
    await expect(page.getByRole("dialog", { name: monthLabel(studio.lastMonth) }).getByText("Open", { exact: true })).toBeVisible();

    // Edit, then close again. The late refund stays where it was counted.
    await page.goto(`/reports?month=${studio.lastMonth}`);
    await page.getByRole("dialog", { name: monthLabel(studio.lastMonth) }).getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("dialog", { name: "Close" }).getByRole("button", { name: "Close" }).last().click();
    await expect(page.getByRole("status")).toHaveText("Closed");

    await page.goto("/settings/security");
    await expect(page.getByRole("row", { name: new RegExp(`month\\.reopen · month:${studio.lastMonth}`) })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(`month\\.close · month:${studio.lastMonth}`) })).toHaveCount(2);
  });

  test("UF-29 Record payout: partial, then the rest; the balance drops", async () => {
    await page.goto("/payouts");
    // Last month: Habit's $100 profit, Sam 50%, Lee 40%.
    const due = page.getByRole("row", { name: `Sam $50.00 ${monthShort(studio.lastMonth)} Habit Due —` });
    await expect(due).toBeVisible();
    await expect(page.getByRole("row", { name: `Lee $40.00 ${monthShort(studio.lastMonth)} Habit Due —` })).toBeVisible();
    await due.click();
    const drawer = page.getByRole("dialog", { name: "Record" });
    await expect(drawer.getByLabel("Amount")).toHaveValue("50.00");
    await drawer.getByLabel("Amount").fill("20");
    await drawer.getByLabel("Method").fill("Wise");
    await drawer.getByLabel("Proof").setInputFiles({ name: "sam-invoice.png", mimeType: "image/png", buffer: PNG });
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Recorded");
    await expect(page.getByRole("row", { name: `Sam $30.00 ${monthShort(studio.lastMonth)} Habit Partial —` })).toBeVisible();

    await page.getByRole("row", { name: /^Sam \$30\.00/ }).click();
    await expect(page.getByRole("dialog", { name: "Record" }).getByLabel("Amount")).toHaveValue("30.00");
    await page.getByRole("dialog", { name: "Record" }).getByLabel("Method").fill("Wise");
    await page.getByRole("dialog", { name: "Record" }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Recorded");
    await expect(page.getByRole("row", { name: /^Sam / })).toHaveCount(0);

    await page.goto("/payouts?tab=paid");
    await expect(page.getByRole("row", { name: new RegExp(`^Sam \\$20\\.00 ${monthShort(studio.lastMonth)} Habit Paid`) })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(`^Sam \\$30\\.00 ${monthShort(studio.lastMonth)} Habit Paid`) })).toBeVisible();
    await page.getByRole("row", { name: /^Sam \$20\.00/ }).click();
    await expect(page.getByRole("dialog", { name: "$20.00" }).getByRole("link", { name: "sam-invoice.png" })).toBeVisible();

    // Home: Lee is still owed his $40; the last payout is Sam's $30.
    await page.goto("/");
    const rail = page.getByRole("complementary", { name: "Owed" });
    await expect(rail).toContainText("$40.00");
    await expect(rail).toContainText("1 partner");
    await expect(rail).toContainText("$30.00");
  });

  test("UF-30 Share statement: a PDF, and a link that opens a read-only page without signing in", async ({ browser }) => {
    await page.goto(`/reports?month=${studio.lastMonth}`);
    const month = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    const sam = month.getByRole("group", { name: "Sam" });
    const download = page.waitForEvent("download");
    await sam.getByRole("link", { name: "PDF" }).click();
    const pdf = await download;
    const bytes = readFileSync(await pdf.path());
    expect(bytes.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    expect(bytes.toString("latin1")).toContain("(Statement)");

    await sam.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByRole("status")).toHaveText("Copied");
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/\/s\/[A-Za-z0-9_-]{20,}$/);

    const stranger = await browser.newContext();
    const view = await stranger.newPage();
    await view.goto(link);
    await expect(view.getByRole("heading", { level: 1, name: "Statement" })).toBeVisible();
    await expect(view.getByText(`Sam · ${monthLabel(studio.lastMonth)} · Studio`)).toBeVisible();
    const habitBlock = view.getByRole("region", { name: "Habit" });
    await expect(habitBlock.getByRole("definition").filter({ hasText: "$100.00" }).first()).toBeVisible();
    await expect(habitBlock).toContainText("distributable * 50%");
    await expect(habitBlock).toContainText("$50.00");
    await expect(view.getByRole("region", { name: "Payouts" })).toContainText("Wise");
    await expect(view.getByRole("navigation")).toHaveCount(0); // nothing else of the workspace
    const viewPdf = await view.request.get(`${link}/pdf`);
    expect(viewPdf.headers()["content-type"]).toBe("application/pdf");
    await stranger.close();
  });

  test("UF-31 Export for accountant: a CSV per file for a date range", async () => {
    await page.goto("/reports");
    await page.getByRole("link", { name: "Export" }).click();
    const drawer = page.getByRole("dialog", { name: "Export" });
    const files: Record<string, string> = {};
    for (const label of ["Transactions", "Expenses", "Split", "Payouts"]) {
      const download = page.waitForEvent("download");
      await drawer.getByRole("link", { name: `CSV · ${label}` }).click();
      const file = await download;
      files[label] = readFileSync(await file.path(), "utf8");
    }
    expect(files.Transactions).toContain("habit_lifetime");
    expect(files.Transactions).toMatch(/refund,refunded,Habit.*-100\.00.*,(\d{4}-\d{2})/);
    expect(files.Expenses?.split("\r\n")[0]).toBe("﻿date,vendor,category,project,shared,allocation,currency,amount,base_currency,amount_base,fx_rate,paid_by,note");
    expect(files.Split).toContain(`${studio.lastMonth},closed,Habit,Sam,distributable * 50%,50.00,0.00,50.00`);
    expect(files.Split).toContain(`${studio.lastMonth},closed,Habit,Lee,distributable * 40%,40.00,0.00,40.00`);
    expect(files.Payouts).toContain(",Sam,Habit,");
    expect(files.Payouts).toContain(",USD,20.00,Wise,,sam-invoice.png");
  });

  test("REP-4 P&L by project and month: the Project chip, the month's lines, the CSV", async () => {
    await page.goto("/reports");
    await page.getByRole("button", { name: /Project/ }).click();
    await page.getByRole("menuitem", { name: "Habit", exact: true }).click();
    await expect(page).toHaveURL(/\/reports\?project=[0-9a-f-]{36}$/);
    // Habit alone: last month as it closed; this month its $40 sale and the late −$100 refund.
    await expect(page.getByRole("row", { name: `${monthShort(studio.lastMonth)} Closed $100.00 $100.00` })).toBeVisible();
    await expect(page.getByRole("row", { name: `${monthShort(studio.thisMonth)} Open −$60.00 −$60.00` })).toBeVisible();

    await page.getByRole("row", { name: new RegExp(`^${monthShort(studio.lastMonth)} `) }).click();
    const pnl = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) }).getByRole("region", { name: "Habit" });
    await expect(pnl.getByRole("term").first()).toHaveText("Gross volume");
    const keys = await pnl.getByRole("term").allTextContents();
    const values = await pnl.getByRole("definition").allTextContents();
    expect(Object.fromEntries(keys.map((k, i) => [k, values[i]]))).toEqual({
      "Gross volume": "$100.00",
      Refunds: "$0.00",
      Fees: "$0.00",
      "Net volume": "$100.00",
      Expenses: "$0.00",
      Shared: "$0.00",
      Profit: "$100.00",
      "Partner share": "−$90.00",
      "Your take": "$10.00",
    });

    await page.goto("/reports?export=1");
    const download = page.waitForEvent("download");
    await page.getByRole("dialog", { name: "Export" }).getByRole("link", { name: "CSV · Projects" }).click();
    const csv = readFileSync(await (await download).path(), "utf8");
    expect(csv.split("\r\n")[0]).toBe("\ufeffmonth,status,project,gross,refunds,fees,taxes,net,expenses,shared,contributions,profit,partner_share,your_take");
    expect(csv).toContain(`${studio.lastMonth},closed,Habit,100.00,0.00,0.00,0.00,100.00,0.00,0.00,0.00,100.00,90.00,10.00`);
    expect(csv).toContain(`${studio.thisMonth},open,Habit,40.00,100.00,0.00,0.00,-60.00,0.00,0.00,0.00,-60.00,`);
  });
});
