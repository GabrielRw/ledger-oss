import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { fillDate, PNG } from "./expenses";
import { fetchMail, runJobs } from "./helpers";
import { noonOn, quietStudio, sale, type Studio } from "./studio";

/**
 * UF-39 to UF-45: a French micro-entreprise, in euros. Declarations, thresholds
 * and the revenue log go by received date; Home's cards by sale date.
 * Data: Habit Web (Stripe store, paid as it sells) sold €1,000.00 today and
 * €200.00 last month; Habit (App Store, 15% commission) sold €100.00 and
 * €50.00 forty days ago, €127.50 of proceeds Apple hasn't paid yet.
 * Rates: Services BNC 26.1% + CFP 0.2%, then 26.6% + 0.2% after the yearly check.
 */
test.describe.serial("Micro-entreprise mode", () => {
  let page: Page;
  let studio: Studio;
  const monthLabel = (m: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const endOfMonth = (m: string, plus = 0) => {
    const [y, mm] = m.split("-").map(Number) as [number, number];
    const d = new Date(Date.UTC(y, mm + plus, 0, 12));
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(d.getUTCFullYear() !== new Date().getUTCFullYear() ? { year: "numeric" } : {}) }).format(d);
  };
  const card = (name: string) => page.getByRole("article", { name, exact: true });
  const year = () => studio.today.slice(0, 4);

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    studio = await quietStudio(page, "micro", "EUR");
    const eur = { currency: "EUR" };
    await sale(page.request, studio, 1000, Date.now() - 60_000, "web", eur);
    await sale(page.request, studio, 200, noonOn(studio.lastMonth, 10), "web", eur);
    const fortyDaysAgo = Date.now() - 40 * 86_400_000;
    await sale(page.request, studio, 100, fortyDaysAgo, "habit", { ...eur, commission: 0.15 });
    await sale(page.request, studio, 50, fortyDaysAgo + 60_000, "habit", { ...eur, commission: 0.15 });
  });

  test.afterAll(async () => {
    await page.close();
  });

  test("UF-39 Turn on micro mode: Status, Activity, Declaration → contributions across the app", async () => {
    await page.goto("/");
    await expect(card("Gross volume")).toBeVisible();
    await expect(card("Contributions")).toHaveCount(0);

    await page.goto("/settings/workspace");
    const status = page.getByRole("form", { name: "Status" });
    await status.getByRole("radio", { name: "Micro-entreprise" }).check();
    await expect(status.getByLabel("Activity")).toHaveValue("services_bnc");
    await status.getByRole("radio", { name: "Monthly" }).check();
    await expect(status.getByRole("radio", { name: "Net volume" })).toBeChecked(); // App Store: proceeds
    await status.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

    const rates = page.getByRole("form", { name: "Rates" });
    await expect(rates.getByLabel("Contributions · Services BNC")).toHaveValue("26.1");
    await expect(rates.getByLabel("CFP · Services BNC")).toHaveValue("0.2");
    await expect(rates.getByLabel("Revenue cap · Services")).toHaveValue("83600");
    await expect(rates.getByRole("row", { name: /Contributions · Services BNC.*Jan 1/ })).toBeVisible();

    // The cards count by sale date, contributions estimated on those sales: today's €1,000.00 at 26.3%.
    await page.goto("/");
    await expect(card("Received")).toHaveCount(0);
    await expect(card("Gross volume")).toContainText("€1,000.00");
    await expect(card("Contributions")).toContainText("€263.00");
    await expect(card("After URSSAF")).toContainText("€737.00");
    await expect(card("Profit")).toContainText("€1,000.00"); // before URSSAF: what partners split
    await expect(card("Your take")).toContainText("€737.00"); // URSSAF is the owner's alone
    await expect(card("Expenses")).toBeVisible(); // what Profit is after
    // The App Store sales show although Apple hasn't paid them: €1,000 + €200 + €100 + €50.
    await page.goto("/?range=6m");
    await expect(card("Gross volume")).toContainText("€1,350.00");
    await expect(card("Revenue cap")).toContainText("of €83,600 cap");
    const rail = page.getByRole("complementary", { name: "Owed" });
    await expect(rail).toContainText("To declare");
    await expect(rail).toContainText("€52.60"); // last month: €200.00 × 26.3%
    await expect(rail).toContainText(`Due ${endOfMonth(studio.thisMonth)}`);
    await expect(page.getByRole("status").filter({ hasText: `Rates ${year()}` })).toBeVisible();

    await page.goto("/reports");
    await expect(page.getByRole("complementary", { name: "Reports" }).getByRole("link", { name: "Declarations" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Reports" }).getByRole("link", { name: "Revenue log" })).toBeVisible();
  });

  test("UF-44 Yearly rate check: the banner → Rates → edit → Confirm, valid from Jan 1", async () => {
    await page.goto("/");
    const banner = page.getByRole("status").filter({ hasText: `Rates ${year()}` });
    await banner.getByRole("link", { name: "Confirm" }).click();
    await expect(page).toHaveURL(/\/settings\/workspace#rates$/);
    const rates = page.getByRole("form", { name: "Rates" });
    await rates.getByLabel("Contributions · Services BNC").fill("26.6");
    await rates.getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("form", { name: "Rates" }).getByLabel("Contributions · Services BNC")).toHaveValue("26.6");
    await expect(page.getByRole("form", { name: "Rates" }).getByRole("row", { name: /Contributions · Services BNC.*Jan 1/ })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: `Rates ${year()}` })).toHaveCount(0);

    await page.goto("/");
    await expect(card("Contributions")).toContainText("€268.00"); // €1,000.00 × 26.8%
  });

  test("UF-40 Mark Apple payment received: the bank amount and day; the gap is an adjustment", async () => {
    await page.goto("/revenue");
    await page.getByRole("complementary", { name: "Revenue" }).getByRole("link", { name: "Expected" }).click();
    const row = page.getByRole("row", { name: /^€127\.50 Expected .* App Store/ });
    await expect(row).toBeVisible();
    await row.click();
    const drawer = page.getByRole("dialog", { name: /^App Store · / });
    await expect(drawer).toContainText("€127.50");
    await drawer.getByLabel("Amount").fill("126.90");
    await fillDate(drawer, "Date", studio.today);
    await drawer.getByRole("button", { name: "Mark received" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    const received = page.getByRole("row", { name: /^€126\.90 Received .* App Store/ });
    await expect(received).toBeVisible();
    await received.click();
    await expect(page.getByRole("dialog", { name: /^App Store · / })).toContainText("−€0.60");

    // The cards already counted those sales on their sale date; the payment doesn't move them.
    await page.goto("/?range=6m");
    await expect(card("Gross volume")).toContainText("€1,350.00");
  });

  test("UF-41 Declare to URSSAF: period → amounts per activity → Mark declared with amount paid", async () => {
    await page.goto("/reports/declarations");
    const row = page.getByRole("row", { name: new RegExp(`^${monthLabel(studio.lastMonth)} Due €200\\.00 €53\\.60`) });
    await expect(row).toBeVisible();
    await row.click();
    const drawer = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    await expect(drawer).toContainText("Services BNC");
    await drawer.getByRole("button", { name: "Copy · Services BNC" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("200.00");
    await expect(drawer.getByRole("link", { name: "urssaf.fr" })).toHaveAttribute("href", /urssaf\.fr/);
    await expect(drawer.getByLabel("Paid")).toHaveValue("53.60");
    await drawer.getByRole("button", { name: "Mark declared" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(`^${monthLabel(studio.lastMonth)} Declared`) })).toBeVisible();

    // The reminder moves on to the month in progress.
    await page.goto("/");
    const rail = page.getByRole("complementary", { name: "Owed" });
    await expect(rail).toContainText("€302.01");
    await expect(rail).toContainText(`Due ${endOfMonth(studio.thisMonth, 1)}`);
  });

  test("UF-42 Threshold warning: past 80% of the VAT threshold → banner and email, once", async () => {
    await sale(page.request, studio, 29000, Date.now() - 30_000, "web", { currency: "EUR" });
    await page.goto("/");
    const banner = page.getByRole("status").filter({ hasText: "VAT threshold" });
    await expect(banner).toContainText("of €37,500 cap");
    await expect(card("VAT threshold")).toContainText("of €37,500 cap");
    await expect(card("VAT threshold").getByRole("meter")).toBeVisible();

    const ran = await runJobs(page, "micro-alerts");
    expect(ran["micro-alerts"]).toBeGreaterThanOrEqual(1);
    const mail = await fetchMail(studio.email, "VAT threshold");
    expect(mail?.subject).toMatch(/^VAT threshold · 8\d% of €37,500 cap$/);
    await runJobs(page, "micro-alerts");
    const again = await fetch(`${process.env.MAILPIT_URL ?? "http://localhost:8025"}/api/v1/search?query=${encodeURIComponent(`to:${studio.email} subject:"VAT threshold"`)}`);
    expect(((await again.json()) as { messages_count: number }).messages_count).toBe(1);
  });

  test("UF-43 Export revenue log: a year → CSV or PDF, one line per receipt", async () => {
    await page.goto("/reports");
    await page.getByRole("complementary", { name: "Reports" }).getByRole("link", { name: "Revenue log" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Revenue log" })).toBeVisible();
    await expect(page.getByRole("row", { name: /App Store App Store €126\.90/ })).toBeVisible();

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "CSV" }).click();
    const csv = readFileSync(await (await download).path(), "utf8").replace(/^﻿/, "");
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("date_received,payer,amount,currency,method,reference,project");
    expect(lines).toContain(`${studio.today},App Store,126.90,EUR,App Store,App Store · ${lines.find((l) => l.includes("App Store ·"))?.split("App Store · ")[1]?.split(",")[0]},Habit`);
    expect(lines.filter((l) => l.includes(",1000.00,EUR,Stripe,"))).toHaveLength(1);
    expect(lines.filter((l) => l.includes(",29000.00,EUR,Stripe,"))).toHaveLength(1);
    const pdf = await page.request.get(`/api/revenue-log?year=${year()}&format=pdf`);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
  });

  test("UF-45 Partner invoice as proof: Record requires the partner's invoice; the statement says Invoice", async () => {
    await page.goto("/projects");
    await page.getByRole("row", { name: /^Habit Web / }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Habit Web" })).toBeVisible();
    const project = page.url().split("?")[0] as string;
    await page.goto(`${project}?tab=split&add=1`);
    const add = page.getByRole("dialog", { name: "Add partner" });
    await add.getByLabel("Name").fill("Sam");
    await add.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await page.getByRole("row", { name: /^Sam / }).click();
    const rule = page.getByRole("dialog", { name: "Sam" });
    await rule.getByRole("textbox", { name: "Percent" }).fill("50");
    await rule.getByLabel("Effective from").selectOption(studio.lastMonth);
    await rule.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

    // Split tab: Sam's half is of profit before URSSAF; the owner's column carries the contributions.
    const short = (m: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
    await page.goto(`${project}?tab=split&range=all`);
    const months = page.getByRole("table").filter({ hasText: "PERIOD" });
    await expect(months.getByRole("columnheader")).toHaveText(["", "What Habit Web made", "Where the profit goes", "PERIOD", "GROSS", "NET", "PROFIT", "SAM", "URSSAF (YOU)", "YOU KEEP", ""]);
    const lastRow = months.getByRole("row", { name: new RegExp(`^${short(studio.lastMonth)} €200\\.00 €200\\.00 €200\\.00 €100\\.00 €53\\.60 €46\\.40 Sam 50% · URSSAF 27% · You 23%$`) });
    await expect(lastRow).toBeVisible();
    await lastRow.click();
    const steps = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    await expect(steps.getByRole("term").last()).toHaveText("You keep");
    await expect(steps.getByRole("term").nth(-2)).toHaveText("Your URSSAF, 26.8% of €200.00");
    await expect(steps.getByRole("definition").last()).toHaveText("€46.40");

    await page.goto("/payouts?record=1");
    const drawer = page.getByRole("dialog", { name: "Record" });
    await drawer.getByLabel("Period").selectOption(studio.lastMonth);
    await drawer.getByLabel("Amount").fill("100.00"); // €200.00 × 50%: URSSAF isn't Sam's
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(drawer.getByRole("alert")).toHaveText("Invoice"); // refused without the invoice
    await drawer.getByLabel("Invoice").setInputFiles({ name: "invoice-sam.png", mimeType: "image/png", buffer: PNG });
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Recorded" })).toBeVisible();

    await page.goto("/payouts?tab=paid");
    await page.getByRole("row", { name: /^Sam €100\.00/ }).click();
    await expect(page.getByRole("dialog", { name: "€100.00" }).getByRole("link", { name: "invoice-sam.png" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "€100.00" })).toContainText("Invoice");

    await page.goto(`/reports?month=${studio.lastMonth}`);
    const month = page.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    const download = page.waitForEvent("download");
    await month.getByRole("group", { name: "Sam" }).getByRole("link", { name: "PDF" }).click();
    const bytes = readFileSync(await (await download).path()).toString("latin1");
    expect(bytes).toContain("(Invoice)");
    expect(bytes).not.toContain("(Contributions)"); // a partner's statement never shows URSSAF
  });
});
