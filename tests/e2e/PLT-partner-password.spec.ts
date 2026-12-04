import { expect, test } from "@playwright/test";
import { addPartner } from "../../scripts/add-partner";
import { setPassword } from "../../scripts/set-password";
import { uniqueEmail } from "./helpers";
import { quietStudio } from "./studio";

/**
 * A partner without email (`npm run add-partner`): their account is made,
 * linked to their partner record, and given a password; they sign in with it
 * and see a partner's view, as after UF-32's invite.
 */
test("partner by password: add-partner, then sign in to their own view", async ({ browser, page: owner }) => {
  const url = process.env.DATABASE_URL ?? "postgres://ledger:ledger@localhost:5432/ledger_test";
  await quietStudio(owner, "pwpartner");
  const name = `Alex${Date.now()}`;
  const email = uniqueEmail("alex");

  await owner.goto("/settings/partners?partner=new");
  const add = owner.getByRole("dialog", { name: "Add partner" });
  await add.getByLabel("Name").fill(name);
  await add.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await addPartner(url, email, name);
  await setPassword(url, email, "her own password");

  const partner = await (await browser.newContext()).newPage();
  await partner.goto("/sign-in");
  await partner.getByLabel("Email").fill(email);
  await partner.getByLabel("Password").fill("her own password");
  await partner.getByRole("button", { name: "Continue" }).click();
  await expect(partner).toHaveURL(/\/$/);
  const nav = partner.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link")).toHaveText(["Home", "Payouts", "Reports"]);

  await owner.goto("/settings/partners");
  await expect(owner.getByRole("row", { name: new RegExp(`^${name} .*Connected`) })).toBeVisible();
});

test("second owner by password: add-partner --owner sees and edits everything", async ({ browser, page: owner }) => {
  const url = process.env.DATABASE_URL ?? "postgres://ledger:ledger@localhost:5432/ledger_test";
  await quietStudio(owner, "pwowner");
  const name = `Cofounder${Date.now()}`;
  const email = uniqueEmail("second-owner");

  await owner.goto("/settings/partners?partner=new");
  const add = owner.getByRole("dialog", { name: "Add partner" });
  await add.getByLabel("Name").fill(name);
  await add.getByRole("button", { name: "Save" }).click();
  await expect(owner.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  await addPartner(url, email, name, "owner");
  await setPassword(url, email, "the same password");

  const second = await (await browser.newContext()).newPage();
  await second.goto("/sign-in");
  await second.getByLabel("Email").fill(email);
  await second.getByLabel("Password").fill("the same password");
  await second.getByRole("button", { name: "Continue" }).click();
  await expect(second).toHaveURL(/\/$/);
  const nav = second.getByRole("navigation", { name: "Primary" });
  await expect(nav.getByRole("link")).toHaveText(["Home", "Revenue", "Expenses", "Projects", "Payouts", "Reports"]);
  // Owner-only pages open for them (a partner is sent back to Home).
  for (const path of ["/projects", "/settings/sources"]) {
    await second.goto(path);
    await expect(second).toHaveURL(new RegExp(`${path}$`));
  }
});
