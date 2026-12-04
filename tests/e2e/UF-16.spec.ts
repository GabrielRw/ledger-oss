import { expect, test } from "@playwright/test";
import { addExpense } from "./expenses";
import { noonOn, quietStudio, sale } from "./studio";

/**
 * UF-16 Losses and reimbursements (and UF-35, a negative month).
 * Habit: last month sold $100 and Sam paid a $150 tool himself (profit −$50);
 * this month it sold $200. Sam has 50% of profit from last month.
 */
test("UF-16 the loss rule and Reimburse first change what the open months give", async ({ page, request }) => {
  const studio = await quietStudio(page, "uf16");
  await sale(request, studio, 100, noonOn(studio.lastMonth, 10));
  await sale(request, studio, 200, Date.now() - 60_000);

  await page.goto("/projects");
  await page.getByRole("row", { name: /^Habit \$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Habit" })).toBeVisible();
  const habit = page.url().split("?")[0] as string;
  await page.goto(`${habit}?tab=split&add=1`);
  const add = page.getByRole("dialog", { name: "Add partner" });
  await add.getByLabel("Name").fill("Sam");
  await add.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.getByRole("row", { name: /^Sam / }).click();
  const rule = page.getByRole("dialog", { name: "Sam" });
  await rule.getByRole("textbox", { name: "Percent" }).fill("50");
  await rule.getByLabel("Effective from").selectOption(studio.lastMonth);
  await rule.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");

  await addExpense(page, { amount: "150", vendor: "Figma", project: "Habit", paidBy: "Sam", date: `${studio.lastMonth}-15` });

  const sam = async (thisMonth: string, owed: string) => {
    await page.goto(`${habit}?tab=split`);
    await expect(page.getByRole("row", { name: /^Sam / })).toHaveAccessibleName(`Sam distributable * 50% ${thisMonth} ${owed}`);
  };
  async function settings(loss: "Carry forward" | "Share losses" | "Owner absorbs", reimburse: boolean) {
    await page.goto(`${habit}?tab=settings`);
    await page.getByRole("radio", { name: loss }).check();
    const box = page.getByRole("checkbox", { name: "Reimburse first" });
    if (reimburse) await box.check();
    else await box.uncheck();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved");
  }

  // Carry forward (default): last month's −$50 is offset first; this month shares $150.
  await sam("$75.00", "$75.00");
  // UF-35: the negative month shows its loss and gives Sam nothing.
  await page.goto(`/reports?month=${studio.lastMonth}`);
  await expect(page.getByRole("dialog").getByRole("definition").filter({ hasText: "−$50.00" })).toBeVisible();

  // Share losses: Sam takes half of last month's loss, then half of this month's $200.
  await settings("Share losses", false);
  await sam("$100.00", "$75.00");

  // Owner absorbs: the loss is the owner's alone.
  await settings("Owner absorbs", false);
  await sam("$100.00", "$100.00");

  // Reimburse first: Sam gets his $150 back before anything is split ($100 last month, $50 this month).
  await settings("Carry forward", true);
  await sam("$125.00", "$225.00");
});
