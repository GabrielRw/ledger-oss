import { expect, test } from "@playwright/test";
import { buildSignatureHeader } from "../../src/integrations/signature";
import { signUpWithWorkspace, uniqueEmail } from "./helpers";
import { connectWithKey, openConnection, waitForConnected } from "./sources";

/**
 * CON-7 Stripe webhooks: a signed `charge.succeeded` for a charge the backfill
 * never saw is verified against the connection's signing secret, logged once,
 * and refetched by a job; the row appears in Revenue. Bad signatures and
 * test-mode events are turned away.
 */
test("a signed Stripe event lands as a row; unsigned, replayed and test-mode events do not", async ({ page, request }) => {
  await signUpWithWorkspace(page, uniqueEmail("whs"), "Studio");
  await connectWithKey(page, "Stripe", "rk_live_mock_full");
  await waitForConnected(page, "Studio Stripe");

  // The owner pastes the endpoint's signing secret from the Stripe dashboard.
  const secret = `whsec_test_${Date.now()}`;
  await openConnection(page, "Studio Stripe");
  const conn = page.getByRole("dialog", { name: "Studio Stripe" });
  await expect(conn.getByLabel("URL")).toHaveText(/\/api\/webhooks\/stripe$/);
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/settings/sources"));
  await conn.getByRole("textbox", { name: "whsec" }).fill(secret);
  await conn.getByRole("textbox", { name: "whsec" }).press("Enter");
  await saved;
  await expect(conn.getByRole("textbox", { name: "whsec" })).toHaveAttribute("placeholder", /✓/);

  await page.goto("/revenue?range=12m");
  const table = page.getByRole("table");
  await expect(table.getByRole("row", { name: /\$19\.00/ })).toHaveCount(0);

  const event = (id: string, livemode = true) =>
    JSON.stringify({
      object: "event",
      id,
      api_version: "2026-09-30.endive",
      created: Math.floor(Date.now() / 1000),
      livemode,
      type: "charge.succeeded",
      data: { object: { object: "charge", id: "ch_7", amount: 1900, currency: "usd", livemode } },
    });
  const post = (body: string, header: string | null) =>
    request.post("/api/webhooks/stripe", { headers: { "content-type": "application/json", ...(header ? { "stripe-signature": header } : {}) }, data: body });

  // Signed with the connection's secret: accepted and queued for a refetch.
  const body = event(`evt_${Date.now()}`);
  const ok = await post(body, buildSignatureHeader(body, secret));
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ received: true, outcome: "queued" });

  // The same event again is a duplicate; a wrong secret, a stale timestamp and no header are refused.
  expect(await (await post(body, buildSignatureHeader(body, secret))).json()).toMatchObject({ duplicate: true });
  expect((await post(body, buildSignatureHeader(body, "whsec_other"))).status()).toBe(400);
  expect((await post(body, buildSignatureHeader(body, secret, Math.floor(Date.now() / 1000) - 600))).status()).toBe(400);
  expect((await post(body, null)).status()).toBe(400);
  expect((await post("{not json", buildSignatureHeader("{not json", secret))).status()).toBe(400);

  // Test-mode events are acknowledged and ignored.
  const testBody = event(`evt_test_${Date.now()}`, false);
  expect(await (await post(testBody, buildSignatureHeader(testBody, secret))).json()).toMatchObject({ received: true, ignored: "test_mode" });

  // The job fetched the charge's balance transaction: one new row, with its fee.
  await expect
    .poll(
      async () => {
        await page.goto("/revenue?range=12m");
        return table.getByRole("row", { name: /\$19\.00/ }).count();
      },
      { timeout: 30_000, intervals: [1000, 2000] },
    )
    .toBe(1);
  await table.getByRole("row", { name: /\$19\.00/ }).click();
  const drawer = page.getByRole("dialog", { name: "$19.00" });
  await expect(drawer.getByText("$0.85")).toBeVisible();
  await expect(drawer.getByText("$18.15")).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Stripe" })).toHaveAttribute("href", "https://dashboard.stripe.com/payments/ch_7");
});
