import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { monthsBefore, todayInParis } from "./expenses";
import { connectWithKey, revenueCatPurchase, revenueCatWebhook, waitForConnected } from "./sources";

/**
 * A workspace with RevenueCat's apps but no history (`rc_mock_quiet`, or a
 * flaky key the mock can be told to reject), so a flow's numbers are only the
 * sales it posts: Habit and Habit Web, in USD.
 */
export type Studio = { email: string; hook: { url: string; header: string }; thisMonth: string; lastMonth: string; today: string };

export async function quietStudio(page: Page, prefix: string, currency = "USD", key = "rc_mock_quiet"): Promise<Studio> {
  const email = uniqueEmail(prefix);
  await signUpWithWorkspace(page, email, "Studio", currency);
  await connectWithKey(page, "RevenueCat", key);
  await waitForConnected(page, "Habit Apps");
  const hook = await revenueCatWebhook(page);
  const today = todayInParis();
  return { email, hook, today, thisMonth: today.slice(0, 7), lastMonth: monthsBefore(today, 1).slice(0, 7) };
}

let seq = 0;

/**
 * A sale with no store commission or tax, so net = price. `app` "web" is Habit Web (Stripe store).
 * `opts.currency` prices it in another currency (EUR for a micro-entreprise); `opts.commission` takes the store's cut.
 */
export async function sale(
  request: APIRequestContext,
  studio: Studio,
  price: number,
  at: number,
  app: "habit" | "web" = "habit",
  opts: { currency?: string; commission?: number } = {},
): Promise<string> {
  const id = `evt_${Date.now()}_${++seq}`;
  const over = app === "web" ? { app_id: "app_stripe", store: "STRIPE", product_id: "habit_web_lifetime" } : { product_id: "habit_lifetime" };
  const money = opts.currency ? { currency: opts.currency } : {};
  const res = await request.post(studio.hook.url, {
    headers: { authorization: studio.hook.header },
    data: revenueCatPurchase(id, price, at, { commission_percentage: opts.commission ?? 0, ...over, ...money }),
  });
  expect(res.status()).toBe(200);
  return id;
}

/** A refund of an earlier sale (RevenueCat CANCELLATION with reason CUSTOMER_SUPPORT). */
export async function refund(request: APIRequestContext, studio: Studio, saleId: string, price: number, purchasedAt: number, at: number): Promise<void> {
  const res = await request.post(studio.hook.url, {
    headers: { authorization: studio.hook.header },
    data: revenueCatPurchase(`${saleId}_refund`, -price, at, {
      type: "CANCELLATION",
      cancel_reason: "CUSTOMER_SUPPORT",
      commission_percentage: 0,
      price_in_purchased_currency: -price,
      transaction_id: `tx_${saleId}`,
      purchased_at_ms: purchasedAt,
      product_id: "habit_lifetime",
    }),
  });
  expect(res.status()).toBe(200);
}

/** Noon UTC on a day of a month ("2026-09", 10). */
export function noonOn(month: string, dayOfMonth: number): number {
  return Date.parse(`${month}-${String(dayOfMonth).padStart(2, "0")}T12:00:00Z`);
}
