import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { addExpense, fillExpense, monthsBefore, todayInParis } from "./expenses";
import { connectWithKey, revenueCatPurchase, revenueCatWebhook, waitForConnected } from "./sources";

/**
 * UF-25 Allocate shared cost: a Shared expense → Even, By revenue, Custom %,
 * or Owner pays → each project's shared cost updates.
 *
 * Data: six months back, a month with only two sales: Habit $30 and Habit Web
 * $10, no store commission. A $100 shared expense that month splits 50/50
 * evenly, 75/25 by revenue, as typed with Custom, and not at all with Owner pays.
 */
test("UF-25 a shared expense splits across projects by each of the four modes", async ({ page, request }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf25"), "Studio", "USD");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");

  const month = monthsBefore(todayInParis(), 6).slice(0, 7);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const at = Date.parse(`${month}-10T12:00:00Z`);
  const hook = await revenueCatWebhook(page);
  const sales = [
    revenueCatPurchase(`evt_uf25_h_${Date.now()}`, 30, at, { commission_percentage: 0, product_id: "habit_lifetime" }),
    revenueCatPurchase(`evt_uf25_w_${Date.now()}`, 10, at, { app_id: "app_stripe", store: "STRIPE", commission_percentage: 0, product_id: "habit_web_lifetime" }),
  ];
  for (const sale of sales) expect((await request.post(hook.url, { headers: { authorization: hook.header }, data: sale })).status()).toBe(200);

  await addExpense(page, { amount: "100", vendor: "Notion", project: "Shared", allocation: "Even", category: "Tools", date: `${month}-15` });

  const home = `/?from=${month}-01&to=${month}-${String(last).padStart(2, "0")}`;
  const card = (name: string) => page.getByRole("article", { name });
  async function forProject(name: string | null) {
    await page.goto(home);
    if (name) {
      await page.getByRole("button", { name: /^Project/ }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
      await expect(page.getByRole("button", { name: /^Project/ })).toContainText(name);
    }
  }
  async function expectExpenses(habit: string, web: string, all = "$100.00") {
    await forProject("Habit");
    await expect(card("Expenses")).toContainText(habit);
    await forProject("Habit Web");
    await expect(card("Expenses")).toContainText(web);
    await forProject(null);
    await expect(card("Expenses")).toContainText(all);
  }
  async function setAllocation(change: Parameters<typeof fillExpense>[1]) {
    await page.goto("/expenses?tab=shared");
    await page.getByRole("row", { name: /Notion/ }).click();
    const drawer = page.getByRole("dialog", { name: "$100.00" });
    await fillExpense(drawer, change);
    await drawer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
  }

  // Even: both projects were active that month.
  await expectExpenses("$50.00", "$50.00");
  await forProject("Habit");
  await expect(card("Net volume")).toContainText("$30.00");
  await expect(card("Profit")).toContainText("−$20.00");

  // By revenue: that month's nets, 30 to 10.
  await setAllocation({ allocation: "By revenue" });
  await expectExpenses("$75.00", "$25.00");

  // Custom: the percentages typed on the expense; they must add up to 100.
  await page.goto("/expenses?tab=shared");
  await page.getByRole("row", { name: /Notion/ }).click();
  const drawer = page.getByRole("dialog", { name: "$100.00" });
  await fillExpense(drawer, { allocation: "Custom", custom: { Habit: "70", "Habit Web": "20" } });
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(drawer.getByRole("group", { name: "Custom" }).getByLabel("Habit", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await fillExpense(drawer, { custom: { "Habit Web": "30" } });
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expectExpenses("$70.00", "$30.00");

  // Owner pays: no project carries it, the business still spent it.
  await setAllocation({ allocation: "Owner pays" });
  await expectExpenses("$0.00", "$0.00");
  await forProject("Habit");
  await expect(card("Profit")).toContainText("$30.00");
});
