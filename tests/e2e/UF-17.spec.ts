import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, revenueCatPurchase, revenueCatWebhook, waitForConnected } from "./sources";

/**
 * UF-17 Check Home: open the app → Today and Your overview → switch metric,
 * date range, granularity, compare, project → numbers for any range.
 *
 * Data: the mock Stripe account (USD) and RevenueCat project, plus a $12.99
 * App Store sale posted to the webhook just now. Totals over 12 months are
 * fixed by the mocks: Stripe $460.00 gross / $366.98 net (one renewal carries
 * $4.83 of invoice tax), RevenueCat
 * $4.99 + $4.99 + €4.99 (→ $5.39 at the mock 1.08), the refund cancelling
 * the euro sale, store commission 15–30%.
 */
test("UF-17 Today, the rail and Your overview answer for any range", async ({ page, request }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf17"), "Studio", "USD");

  // Nothing synced yet: values read —, never $0.00.
  await expect(page.getByRole("group", { name: "Gross volume" })).toContainText("—");
  await expect(page.getByRole("article", { name: "Gross volume" })).toContainText("—");
  await expect(page.getByRole("complementary", { name: "Owed" })).toContainText("—");

  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");
  const hook = await revenueCatWebhook(page);
  const sale = await request.post(hook.url, { headers: { authorization: hook.header }, data: revenueCatPurchase(`evt_uf17_${Date.now()}`, 12.99, Date.now() - 1_000) });
  expect(sale.status()).toBe(200);

  // Today: gross so far, then net and profit (15% commission), against yesterday or the same day last week.
  await page.goto("/");
  await expect(page.getByRole("group", { name: "Gross volume" })).toContainText("$12.99");
  await page.getByRole("button", { name: "Gross volume" }).click();
  await page.getByRole("menuitem", { name: "Net volume" }).click();
  await expect(page.getByRole("group", { name: "Net volume" })).toContainText("$11.04");
  await page.getByRole("button", { name: "Net volume" }).click();
  await page.getByRole("menuitem", { name: "Profit" }).click();
  await expect(page.getByRole("group", { name: "Profit" })).toContainText("$11.04");
  await expect(page.getByRole("group", { name: "Yesterday" })).toContainText("$");
  await page.getByRole("button", { name: "Yesterday" }).click();
  await page.getByRole("menuitem", { name: "Same day last week" }).click();
  await expect(page.getByRole("group", { name: "Same day last week" })).toContainText("$");

  // Hovering the start of the day reads midnight.
  const todayChart = page.getByTestId("today-chart");
  const tb = await todayChart.boundingBox();
  if (!tb) throw new Error("no Today chart");
  await page.mouse.move(tb.x + 1, tb.y + tb.height / 2);
  await expect(page.getByRole("group", { name: "Profit" })).toContainText("12:00 AM");
  await expect(page.getByRole("group", { name: "Profit" })).toContainText("$0.00");
  await page.mouse.move(tb.x - 40, tb.y - 40);
  await expect(page.getByRole("group", { name: "Profit" })).toContainText("$11.04");

  // Your overview defaults: Last 7 days, Daily, Compare to the previous period, all projects.
  const rangeChip = page.getByRole("button", { name: /^Date range/ });
  await expect(rangeChip).toContainText("Last 7 days");
  await expect(page.getByRole("button", { name: "Daily" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Compare.*Previous period/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Project/ })).toContainText("All");
  const card = (name: string) => page.getByRole("article", { name });
  await expect(card("Gross volume")).toContainText("previous period");

  // Hover the last point of a card: today's bucket with the previous period's value.
  const plot = card("Gross volume").getByTestId("card-chart");
  const pb = await plot.boundingBox();
  if (!pb) throw new Error("no card chart");
  await plot.hover({ position: { x: pb.width - 1, y: pb.height / 2 } }); // scrolls it into view first
  const tip = card("Gross volume").getByRole("tooltip");
  await expect(tip).toBeVisible();
  await expect(tip).toContainText("$12.99");
  await expect(tip).toContainText("previous period");
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);

  // Last 12 months from the popover: every sale the mocks hold.
  await rangeChip.click();
  const picker = page.getByRole("dialog", { name: "Date range" });
  await expect(picker.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
  await picker.getByRole("button", { name: "Last 12 months" }).click();
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/range=12m/);
  await expect(picker).toHaveCount(0);
  await expect(rangeChip).toContainText("Last 12 months");
  await expect(page.getByRole("button", { name: "Monthly" })).toBeVisible(); // a year reads monthly by default
  await expect(card("Gross volume")).toContainText("$488.36");
  await expect(card("Net volume")).toContainText("$386.50");
  await expect(card("Profit")).toContainText("$386.50");
  await expect(card("Your take")).toContainText("$386.50");
  await expect(card("Expenses")).toContainText("—");
  await expect(card("MRR")).toContainText("$58.16"); // $29 + $290/12 on Stripe, $4.99 on the App Store
  await expect(card("Gross volume")).toContainText("$0.00 previous period");

  // Project: Habit only.
  await page.getByRole("button", { name: /^Project/ }).click();
  await page.getByRole("menuitem", { name: "Habit", exact: true }).click();
  await expect(page).toHaveURL(/project=/);
  await expect(card("Gross volume")).toContainText("$28.36");
  await expect(card("MRR")).toContainText("$4.99");

  // Granularity: weekly buckets, same totals.
  await page.getByRole("button", { name: "Monthly" }).click();
  await page.getByRole("menuitem", { name: "Weekly" }).click();
  await expect(page).toHaveURL(/g=week/);
  await expect(page.getByRole("button", { name: "Weekly" })).toBeVisible();
  await expect(card("Gross volume")).toContainText("$28.36");

  // Compare: previous year, then off with ⊗, then back on.
  await page.getByRole("button", { name: /^Compare.*Previous period/ }).click();
  await page.getByRole("menuitem", { name: "Previous year" }).click();
  await expect(page).toHaveURL(/compare=year/);
  await expect(page.getByRole("button", { name: /^Compare.*Previous year/ })).toBeVisible();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page).toHaveURL(/compare=off/);
  await expect(card("Gross volume")).not.toContainText("previous period");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.getByRole("menuitem", { name: "Previous period" }).click();
  await expect(page).not.toHaveURL(/compare=/);
  await expect(card("Gross volume")).toContainText("previous period");

  // A custom range by clicking two days of this month.
  const tz = "Europe/Paris";
  const now = new Date();
  const dayOfMonth = Number(new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone: tz }).format(now));
  const longName = (d: Date) => new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: tz }).format(d);
  const firstOfMonth = new Date(now.getTime() - (dayOfMonth - 1) * 86_400_000);
  await rangeChip.click();
  await picker.getByRole("button", { name: longName(firstOfMonth) }).click();
  await picker.getByRole("button", { name: longName(now) }).click();
  await expect(picker.getByRole("textbox", { name: "Start DD" })).toHaveValue("01");
  await expect(picker.getByRole("textbox", { name: "End DD" })).toHaveValue(String(dayOfMonth).padStart(2, "0"));
  await expect(picker.getByRole("button", { name: /^Last|^Today|^All time/, pressed: true })).toHaveCount(0);
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-\d{2}/);
  await expect(rangeChip).not.toContainText("Last");

  // Typed dates: January 15–31 of last year, applied with Enter.
  const year = Number(new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: tz }).format(now)) - 1;
  await rangeChip.click();
  await picker.getByRole("textbox", { name: "Start MM" }).click();
  await page.keyboard.type(`0115${year}`);
  await picker.getByRole("textbox", { name: "End MM" }).click();
  await page.keyboard.type(`0131${year}`);
  await expect(picker.getByRole("textbox", { name: "Start YYYY" })).toHaveValue(String(year));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`from=${year}-01-15&to=${year}-01-31`));
  await expect(rangeChip).toContainText(`Jan 15 – 31, ${year}`);
  await expect(card("Gross volume")).toContainText("$0.00");

  // Esc cancels a change; Clear then Apply goes back to the default.
  await rangeChip.click();
  await picker.getByRole("button", { name: "Last 4 weeks" }).click();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`from=${year}-01-15`));
  await rangeChip.click();
  await picker.getByRole("button", { name: "Clear" }).click();
  await expect(picker.getByRole("textbox", { name: "Start MM" })).toHaveValue("");
  await picker.getByRole("button", { name: "Apply" }).click();
  await expect(page).not.toHaveURL(/from=|range=/);
  await expect(rangeChip).toContainText("Last 7 days");

  // View more leads to the rows behind the number, same range and project.
  await card("Net volume").getByRole("link", { name: "View more" }).click();
  await expect(page).toHaveURL(/\/revenue\?tab=all&range=7d&project=/);
  await expect(page.getByRole("button", { name: /^Date range/ })).toContainText("Last 7 days");
  await expect(page.getByRole("button", { name: /^Project/ })).toContainText("Habit");
  await expect(page.getByRole("row", { name: /\$12\.99/ })).toBeVisible();

  // The same popover drives Revenue: All time is its default.
  await page.getByRole("button", { name: /^Date range/ }).click();
  await page.getByRole("dialog", { name: "Date range" }).getByRole("button", { name: "All time" }).click();
  await page.getByRole("dialog", { name: "Date range" }).getByRole("button", { name: "Apply" }).click();
  await expect(page).not.toHaveURL(/range=/);
  await expect(page.getByRole("button", { name: /^Date range/ })).toContainText("All time");
});
