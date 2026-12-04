import { defineConfig, devices } from "@playwright/test";
import { loadLocalEnv } from "./src/lib/load-env";

loadLocalEnv();

const baseURL = process.env.APP_URL ?? "http://localhost:3000";
const mockURL = "http://127.0.0.1:4010";

/**
 * The flows run against mock Stripe, RevenueCat and FX servers
 * (tests/mocks/providers.mjs), never against real accounts. Playwright starts
 * them, and the app pointed at them, unless both already run. Next.js allows
 * one dev server per folder: if `npm run dev` is already up, start it with
 * `npm run dev:mock` instead so the tests reach the mocks.
 */
const mockEnv = {
  STRIPE_API_BASE: `${mockURL}/stripe`,
  REVENUECAT_API_BASE: `${mockURL}/rc/v2`,
  FX_API_BASE: `${mockURL}/fx`,
  STRIPE_WEBHOOK_SECRET: "whsec_mock",
  PUBLIC_WEBHOOK_URL: baseURL,
  APP_URL: baseURL,
  // OAuth (UF-02, UF-04) against the mocks' Stripe App and RevenueCat client.
  STRIPE_APP_CLIENT_ID: "ca_mock",
  STRIPE_SECRET_KEY: "sk_test_mock_platform",
  STRIPE_OAUTH_AUTHORIZE_URL: `${mockURL}/stripe-oauth/authorize`,
  REVENUECAT_CLIENT_ID: "rc_client_mock",
  REVENUECAT_CLIENT_SECRET: "rc_secret_mock",
};

// Set only when a machine must use a Chromium that `npx playwright install`
// did not provide (CI images, sandboxes). Unset on a normal laptop.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  webServer: [
    {
      command: "node tests/mocks/providers.mjs",
      url: `${mockURL}/health`,
      reuseExistingServer: true,
      timeout: 15_000,
    },
    {
      command: "npm run dev",
      url: baseURL,
      reuseExistingServer: true,
      timeout: 120_000,
      env: mockEnv,
    },
  ],
});
