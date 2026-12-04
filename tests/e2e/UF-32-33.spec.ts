import { expect, test, type Browser, type Page } from "@playwright/test";
import { fetchMagicLink, uniqueEmail } from "./helpers";
import { noonOn, quietStudio, sale, type Studio } from "./studio";

/**
 * UF-32 Invite a partner and UF-33 their visit; TEAM-1's accountant too.
 * Data: last month Habit sold $100 and Habit Web $30. Sam has 50% of Habit's profit.
 */
test.describe.serial("Partner access", () => {
  let owner: Page;
  let studio: Studio;
  const samEmail = uniqueEmail("sam");
  const monthShort = (m: string) => new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));
  const monthLabel = (m: string) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`));

  /** A fresh browser that follows an invite: sign in by email, then Continue. */
  async function accept(browser: Browser, email: string): Promise<Page> {
    const link = await fetchMagicLink(email); // the invite email's link
    expect(link).toMatch(/\/invite\/[A-Za-z0-9_-]{20,}$/);
    const page = await (await browser.newContext()).newPage();
    await page.goto(link);
    await expect(page.getByLabel("Email")).toHaveValue(email);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("Link sent")).toBeVisible();
    await page.goto(await fetchMagicLink(email));
    await expect(page).toHaveURL(/\/invite\//);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/$/);
    return page;
  }

  test.beforeAll(async ({ browser }) => {
    owner = await browser.newPage();
    studio = await quietStudio(owner, "team");
    await sale(owner.request, studio, 100, noonOn(studio.lastMonth, 10));
    await sale(owner.request, studio, 30, noonOn(studio.lastMonth, 12), "web");

    await owner.goto("/settings/partners?partner=new");
    const add = owner.getByRole("dialog", { name: "Add partner" });
    await add.getByLabel("Name").fill("Sam");
    await add.getByLabel("Email").fill(samEmail);
    await add.getByRole("button", { name: "Save" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

    await owner.goto("/projects");
    await owner.getByRole("row", { name: /^Habit \$/ }).click();
    await expect(owner.getByRole("heading", { level: 1, name: "Habit" })).toBeVisible();
    const habit = owner.url().split("?")[0] as string;
    await owner.goto(`${habit}?tab=split&add=1`);
    const pick = owner.getByRole("dialog", { name: "Add partner" });
    await pick.getByLabel("Partner").selectOption({ label: "Sam" });
    await pick.getByRole("button", { name: "Save" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await owner.getByRole("row", { name: /^Sam / }).click();
    const rule = owner.getByRole("dialog", { name: "Sam" });
    await rule.getByRole("textbox", { name: "Percent" }).fill("50");
    await rule.getByLabel("Effective from").selectOption(studio.lastMonth);
    await rule.getByRole("button", { name: "Save" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

    // Last month closed, so Sam's share is due.
    await owner.goto(`/reports?month=${studio.lastMonth}`);
    await owner.getByRole("dialog", { name: monthLabel(studio.lastMonth) }).getByRole("button", { name: "Close", exact: true }).click();
    await owner.getByRole("dialog", { name: "Close" }).getByRole("button", { name: "Close" }).last().click();
    await expect(owner.getByRole("status").filter({ hasText: "Closed" })).toBeVisible();
  });

  test.afterAll(async () => {
    await owner.close();
  });

  test("UF-32 Invite partner: Partner → Invite → email → read-only access to their projects", async ({ browser }) => {
    await owner.goto("/settings/partners");
    await owner.getByRole("row", { name: /^Sam / }).click();
    await owner.getByRole("dialog", { name: "Sam" }).getByRole("button", { name: "Invite" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Invited" })).toBeVisible();
    await owner.goto("/settings/partners");
    await expect(owner.getByRole("row", { name: /^Sam .*Invited/ })).toBeVisible();

    const sam = await accept(browser, samEmail);
    await expect(sam.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
    await sam.close();

    await owner.goto("/settings/partners");
    await expect(owner.getByRole("row", { name: /^Sam .*Connected/ })).toBeVisible();
  });

  test("UF-33 Partner visit: Home locked to their projects, their payouts and statements only", async ({ browser }) => {
    const sam = await (await browser.newContext()).newPage();
    // Signs in again from scratch, like any day after the invite.
    await sam.goto("/sign-in");
    await sam.getByLabel("Email").fill(samEmail);
    await sam.getByRole("button", { name: "Continue" }).click();
    await expect(sam.getByText("Link sent")).toBeVisible();
    await sam.goto(await fetchMagicLink(samEmail));
    await expect(sam).toHaveURL(/\/$/);

    // Only Home, Payouts and Reports; no Settings.
    const nav = sam.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link")).toHaveText(["Home", "Payouts", "Reports"]);
    for (const path of ["/revenue", "/expenses", "/projects", "/settings/sources"]) {
      await sam.goto(path);
      await expect(sam).toHaveURL(/\/$/);
    }

    // Home: Habit only (not Habit Web), Your take is Sam's own share, no Add or Edit.
    await sam.goto("/?range=12m");
    await sam.getByRole("button", { name: /Project/ }).click();
    await expect(sam.getByRole("menuitem")).toHaveText(["All", "Habit"]);
    await sam.keyboard.press("Escape");
    await expect(sam.getByRole("article", { name: "Gross volume", exact: true })).toContainText("$100.00");
    await expect(sam.getByRole("article", { name: "Your take", exact: true })).toContainText("$50.00");
    await expect(sam.getByRole("button", { name: "Add" })).toHaveCount(0);
    await expect(sam.getByRole("complementary", { name: "Owed" })).toContainText("$50.00");

    // Payouts: what's due to Sam, nothing to record.
    await sam.goto("/payouts");
    await expect(sam.getByRole("row", { name: new RegExp(`^Sam \\$50\\.00 ${monthShort(studio.lastMonth)} Habit`) })).toBeVisible();
    await expect(sam.getByRole("link", { name: "Record" })).toHaveCount(0);

    // Reports: Sam's months; last month's statement.
    await sam.goto("/reports");
    await sam.getByRole("row", { name: new RegExp(`^${monthShort(studio.lastMonth)} `) }).click();
    const statement = sam.getByRole("dialog", { name: monthLabel(studio.lastMonth) });
    await expect(statement).toContainText(`Sam · ${monthLabel(studio.lastMonth)} · Studio`);
    await expect(statement.getByRole("region", { name: "Habit" })).toContainText("$50.00");
    await expect(statement.getByRole("region", { name: "Habit Web" })).toHaveCount(0);
    const pdf = await sam.request.get(`/api/statements/pdf?partner=00000000-0000-0000-0000-000000000000&month=${studio.lastMonth}`);
    expect(pdf.status()).toBe(404); // nobody else's statement

    // Disconnect: Sam is out.
    await owner.goto("/settings/partners");
    await owner.getByRole("row", { name: /^Sam / }).click();
    await owner.getByRole("dialog", { name: "Sam" }).getByRole("button", { name: "Disconnect" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
    await sam.goto("/");
    await expect(sam).toHaveURL(/\/onboarding\/workspace$/);
  });

  test("TEAM-1 Accountant: invited from Data, reads everything, changes nothing", async ({ browser }) => {
    const email = uniqueEmail("accountant");
    await owner.goto("/settings/data");
    await owner.getByRole("textbox", { name: "Accountant" }).fill(email);
    await owner.getByRole("button", { name: "Invite" }).click();
    await expect(owner.getByRole("status").filter({ hasText: "Invited" })).toBeVisible();

    const acc = await accept(browser, email);
    const nav = acc.getByRole("navigation", { name: "Primary" });
    await expect(nav.getByRole("link")).toHaveText(["Home", "Revenue", "Expenses", "Projects", "Payouts", "Reports"]);
    await acc.goto("/settings/sources");
    await expect(acc).toHaveURL(/\/$/);
    await acc.goto("/payouts");
    await expect(acc.getByRole("link", { name: "Record" })).toHaveCount(0);
    await acc.goto("/reports");
    await expect(acc.getByRole("link", { name: "Export" })).toBeVisible();
    await acc.goto("/expenses");
    await expect(acc.getByRole("link", { name: "Add" })).toHaveCount(0);
  });
});
