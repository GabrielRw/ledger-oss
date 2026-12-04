import { expect, type Page } from "@playwright/test";

/** Shared steps for the Sources flows against the mock providers (tests/mocks/providers.mjs). */

export async function connectWithKey(page: Page, provider: "Stripe" | "RevenueCat", key: string): Promise<void> {
  await page.goto("/settings/sources?connect=1");
  const drawer = page.getByRole("dialog", { name: "Connect" });
  await drawer.getByRole("tab", { name: provider }).click();
  await drawer.getByRole("textbox", { name: "Use a key" }).fill(key);
  await drawer.getByRole("button", { name: "Save" }).click();
}

/** Waits for the connection row to read Connected (the backfill job ran). */
export async function waitForConnected(page: Page, label: string, timeout = 60_000): Promise<void> {
  await expect
    .poll(
      async () => {
        await page.goto("/settings/sources");
        const row = page.getByRole("row", { name: new RegExp(label) });
        return (await row.count()) > 0 ? await row.innerText() : "";
      },
      { timeout, intervals: [1000, 2000, 3000] },
    )
    .toMatch(/Connected/);
}

export async function openConnection(page: Page, label: string): Promise<void> {
  await page.goto("/settings/sources");
  await page.getByRole("row", { name: new RegExp(label) }).click();
  await expect(page.getByRole("dialog", { name: label })).toBeVisible();
}

/** In the connection drawer, maps a source to a project (or "—" to unmap) and waits for the save. */
export async function mapSourceInDrawer(page: Page, connectionLabel: string, sourceName: string, projectLabel: string | null): Promise<void> {
  const select = page.getByRole("dialog", { name: connectionLabel }).getByRole("combobox", { name: `Project · ${sourceName}`, exact: true });
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/settings/sources"));
  await select.selectOption(projectLabel ? { label: projectLabel } : "");
  await saved;
  await expect(select).toBeEnabled();
}

/** The RevenueCat connection's webhook URL and Authorization header, as the drawer shows them. */
export async function revenueCatWebhook(page: Page, label = "Habit Apps"): Promise<{ url: string; header: string }> {
  await openConnection(page, label);
  const conn = page.getByRole("dialog", { name: label });
  return { url: await conn.getByLabel("URL").innerText(), header: await conn.getByLabel("Authorization").innerText() };
}

/** A RevenueCat purchase event body (webhook shape), for posting to the webhook URL. */
export function revenueCatPurchase(id: string, price: number, at: number, over: Record<string, unknown> = {}) {
  return {
    api_version: "1.0",
    event: {
      id,
      type: "INITIAL_PURCHASE",
      app_id: "app_ios",
      app_user_id: "cust_live",
      environment: "PRODUCTION",
      store: "APP_STORE",
      currency: "USD",
      price,
      price_in_purchased_currency: price,
      commission_percentage: 0.15,
      tax_percentage: 0,
      product_id: "habit_lifetime",
      transaction_id: `tx_${id}`,
      purchased_at_ms: at,
      event_timestamp_ms: at,
      ...over,
    },
  };
}
