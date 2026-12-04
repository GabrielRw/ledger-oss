import { expect, test } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, openConnection, waitForConnected } from "./sources";

/**
 * UF-05 RevenueCat key fallback: paste an API v2 key → checked → the project's
 * apps are listed → webhook URL and Authorization header to paste into RevenueCat.
 * UF-06 Backfill: customer events land in Revenue; sandbox never counts.
 * Then a webhook delivery with the header shows up as a row; without it, 401.
 */
test("UF-05 a RevenueCat key lists the apps, sets the webhook and backfills events", async ({ page, request }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf05"), "Studio");

  // A key that cannot read apps is refused with the failing scope.
  await connectWithKey(page, "RevenueCat", "rc_mock_noapps");
  const drawer = page.getByRole("dialog", { name: "Connect" });
  const checks = drawer.getByRole("list", { name: "Use a key" });
  await expect(checks).toBeVisible();
  await expect(checks.getByRole("listitem").filter({ hasText: "Apps" })).toBeVisible();

  // The full key connects. One connection per RevenueCat project, named after it.
  await drawer.getByRole("textbox", { name: "Use a key" }).fill("rc_mock_full");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Connected");
  const conn = page.getByRole("dialog", { name: "Habit Apps" });
  await expect(conn).toBeVisible();

  // Apps are listed under the project, each mappable to a project.
  await expect(conn.getByRole("combobox", { name: "Project · Habit Apps", exact: true })).toBeVisible();
  await expect(conn.getByRole("combobox", { name: "Project · Habit", exact: true })).toBeVisible();
  await expect(conn.getByRole("combobox", { name: "Project · Habit Web", exact: true })).toBeVisible();

  // The webhook was created through the API (the mock allows it) and the details are there to copy.
  const url = await conn.getByLabel("URL").innerText();
  const header = await conn.getByLabel("Authorization").innerText();
  expect(url).toMatch(/\/api\/webhooks\/revenuecat\/[0-9a-f-]{36}$/);
  expect(header).toMatch(/^Bearer \S{20,}$/);
  await expect(conn.getByText(/Connected · wh_/)).toBeVisible();
  await expect(conn.getByRole("button", { name: "Copy" })).toHaveCount(2);

  await waitForConnected(page, "Habit Apps");

  // UF-07 (suggested projects): the apps became projects and every entry is mapped.
  await page.goto("/projects");
  await expect(page.getByRole("cell", { name: "Habit", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Habit Web", exact: true })).toBeVisible();
  await page.goto("/revenue/unmapped");
  await expect(page.getByRole("complementary", { name: "Revenue" }).getByRole("link", { name: "Unmapped" })).not.toContainText(/\d/);

  // UF-06: the backfilled events, by status. The base currency is EUR, so USD rows carry their code.
  await page.goto("/revenue?range=12m");
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /\$4\.99 USD.*Succeeded.*Habit.*App Store.*habit_monthly/ })).toHaveCount(2); // the purchase and its renewal
  await expect(table.getByRole("row", { name: /Renewal · habit_monthly/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /\$9\.99/ })).toBeVisible(); // the Stripe-store sale: no Stripe connection, so it counts
  await expect(table.getByRole("row", { name: /habit_yearly/ })).toHaveCount(0); // free trial
  await expect(table.getByRole("row", { name: /tx_sb|SANDBOX/ })).toHaveCount(0);

  // The EUR sale and its refund sit on the Refunded tab, in the base currency, so no code.
  await page.goto("/revenue?tab=refunded&range=12m");
  await expect(page.getByRole("row", { name: /^Select row €4\.99 Refunded.*Habit.*App Store.*habit_monthly/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /^Select row −€4\.99 Refunded.*Refund · habit_monthly/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Refunded/ })).toHaveCount(2);
  await page.goto("/revenue?tab=all&range=12m");
  await expect(table.getByRole("row", { name: /Select row/ })).toHaveCount(5);

  // The drawer of the USD sale shows the amounts and the EUR equivalent at the daily rate (UF-36).
  await page.goto("/revenue?range=12m");
  await table.getByRole("row", { name: /\$4\.99 USD.*Succeeded.*Habit.*App Store.*Renewal · habit_monthly/ }).click();
  const entry = page.getByRole("dialog", { name: "$4.99" });
  await expect(entry).toBeVisible();
  await expect(entry.getByText("Fees", { exact: true })).toBeVisible();
  await expect(entry.getByText("$0.75")).toBeVisible(); // 15% commission
  await expect(entry.getByText("$4.24")).toBeVisible(); // net
  await expect(entry.getByText(/€3\.9\d/)).toBeVisible(); // net in EUR at the mock rate

  // A delivery to the webhook URL with the Authorization header becomes a row.
  const eventId = `evt_wh_${Date.now()}`;
  const body = {
    api_version: "1.0",
    event: {
      id: eventId,
      type: "RENEWAL",
      app_id: "app_ios",
      app_user_id: "cust_1",
      environment: "PRODUCTION",
      store: "APP_STORE",
      currency: "USD",
      price: 12.99,
      price_in_purchased_currency: 12.99,
      commission_percentage: 0.15,
      tax_percentage: 0,
      product_id: "habit_monthly",
      transaction_id: `tx_${eventId}`,
      original_transaction_id: "tx_1",
      purchased_at_ms: Date.now(),
      event_timestamp_ms: Date.now(),
    },
  };
  const ok = await request.post(url, { headers: { authorization: header, "content-type": "application/json" }, data: body });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ received: true, outcome: "processed" });

  // The same event again is acknowledged, not counted twice.
  const again = await request.post(url, { headers: { authorization: header, "content-type": "application/json" }, data: body });
  expect(await again.json()).toMatchObject({ received: true, duplicate: true });

  // Without the header, or with another one, nothing is accepted.
  expect((await request.post(url, { data: body })).status()).toBe(401);
  expect((await request.post(url, { headers: { authorization: "Bearer nope" }, data: body })).status()).toBe(401);
  expect((await request.post(url.replace(/[0-9a-f-]{36}$/, "00000000-0000-4000-8000-000000000000"), { headers: { authorization: header }, data: body })).status()).toBe(404);

  await page.goto("/revenue?range=12m");
  await expect(table.getByRole("row", { name: /\$12\.99 USD.*Succeeded.*Habit.*App Store.*Renewal · habit_monthly/ })).toHaveCount(1);
});

test("UF-05 the RevenueCat copy of a Stripe sale is dropped once the Stripe account is connected", async ({ page }) => {
  await signUpWithWorkspace(page, uniqueEmail("uf05b"), "Studio");
  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");
  await connectWithKey(page, "RevenueCat", "rc_mock_full");
  await waitForConnected(page, "Habit Apps");

  await page.goto("/revenue?range=12m");
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /\$4\.99/ }).first()).toBeVisible(); // App Store sales stay
  await expect(table.getByRole("row", { name: /\$9\.99/ })).toHaveCount(0); // the Stripe-store copy is gone
  await expect(table.getByRole("row", { name: /\$290\.00/ })).toBeVisible(); // Stripe's own rows are there

  // The Stripe app is still a source, mapped to its own project.
  await openConnection(page, "Habit Apps");
  await expect(page.getByRole("dialog", { name: "Habit Apps" }).getByRole("combobox", { name: "Project · Habit Web", exact: true })).toBeVisible();
});
