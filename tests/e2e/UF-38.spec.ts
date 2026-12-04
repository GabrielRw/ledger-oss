import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fetchMagicLink } from "./helpers";
import { noonOn, quietStudio, sale } from "./studio";

const MOCK = process.env.MOCK_PROVIDERS_URL ?? "http://localhost:4010";

/** The RevenueCat webhooks the mock holds, as the API lists them, every page. */
async function rcWebhookUrls(): Promise<string[]> {
  const urls: string[] = [];
  let next: string | undefined = "/v2/projects/proj_mock/integrations/webhooks?limit=100";
  while (next) {
    const res = await fetch(`${MOCK}/rc${next}`, { headers: { authorization: "Bearer rc_mock_quiet" } });
    const body = (await res.json()) as { items: { url: string }[]; next_page?: string };
    urls.push(...body.items.map((w) => w.url));
    next = body.next_page;
  }
  return urls;
}

/**
 * UF-38 Delete workspace: Settings → Data → Export → Delete → re-auth →
 * tokens revoked (the RevenueCat webhook Ledger made is gone), data erased.
 * PLT-5's export is everything as JSON, without a secret in it.
 */
test("UF-38 export everything, then delete the workspace", async ({ page }) => {
  const studio = await quietStudio(page, "uf38");
  await sale(page.request, studio, 100, noonOn(studio.lastMonth, 10));
  expect(await rcWebhookUrls()).toContain(studio.hook.url);

  // Export: one JSON file with the workspace in it, and no key, token or secret.
  await page.goto("/settings/data");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^ledger-studio-\d{4}-\d{2}-\d{2}\.json$/);
  const text = readFileSync(await file.path(), "utf8");
  const data = JSON.parse(text) as { format: string; workspace: { name: string }; members: { email: string; role: string }[]; entries: { grossBase: string }[]; connections: Record<string, unknown>[] };
  expect(data.format).toBe("ledger-export");
  expect(data.workspace.name).toBe("Studio");
  expect(data.members).toEqual([expect.objectContaining({ email: studio.email, role: "owner" })]);
  expect(data.entries.map((e) => e.grossBase)).toEqual(["10000"]);
  expect(data.connections).toHaveLength(1);
  for (const secret of ["tokenEnc", "webhookSecretEnc", "webhookAuthEnc"]) expect(data.connections[0]).not.toHaveProperty(secret);
  expect(text).not.toContain(studio.hook.header);

  // Delete: the name first, then the re-auth link.
  await page.getByRole("button", { name: "Delete workspace" }).click();
  const modal = page.getByRole("dialog", { name: "Delete workspace" });
  const confirm = modal.getByRole("button", { name: "Delete workspace" });
  await modal.getByLabel("Name").fill("Studi");
  await expect(confirm).toBeDisabled();
  await modal.getByLabel("Name").fill("Studio");
  await confirm.click();
  await expect(modal.getByRole("status")).toHaveText("Link sent");
  await page.goto(await fetchMagicLink(studio.email));
  await expect(page).toHaveURL(/\/settings\/data\?delete=1$/);
  const again = page.getByRole("dialog", { name: "Delete workspace" });
  await again.getByLabel("Name").fill("Studio");
  await again.getByRole("button", { name: "Delete workspace" }).click();

  // Gone: a new workspace to start, the webhook removed, its URL refusing events.
  await expect(page).toHaveURL(/\/onboarding\/workspace$/);
  expect(await rcWebhookUrls()).not.toContain(studio.hook.url);
  const late = await page.request.post(studio.hook.url, { headers: { authorization: studio.hook.header }, data: { event: { id: "evt_late", type: "INITIAL_PURCHASE" } } });
  expect(late.status()).toBe(404);
  const exported = await page.request.get("/api/workspace/export");
  expect(exported.status()).toBe(404);
});
