import { expect, type Locator, type Page } from "@playwright/test";

/** Shared steps for the Expenses flows (UF-22 to UF-25). */

/** Types a date into a `09 / 30 / 2025` field, whatever order the locale puts the segments in. */
export async function fillDate(scope: Page | Locator, label: string, iso: string): Promise<void> {
  const [y, m, d] = iso.split("-") as [string, string, string];
  await scope.getByRole("textbox", { name: `${label} MM` }).fill(m);
  await scope.getByRole("textbox", { name: `${label} DD` }).fill(d);
  await scope.getByRole("textbox", { name: `${label} YYYY` }).fill(y);
}

export type NewExpense = {
  amount: string;
  vendor: string;
  date?: string;
  currency?: string;
  /** Project name, "Shared" or "Unassigned". */
  project?: string;
  allocation?: "Even" | "By revenue" | "Custom" | "Owner pays";
  custom?: Record<string, string>;
  paidBy?: string;
  category?: string;
  receipt?: { name: string; mimeType: string; buffer: Buffer };
  repeat?: "Monthly" | "Yearly";
  amortize?: boolean;
};

/** Fills the expense drawer that is open (Add or an existing row). */
export async function fillExpense(drawer: Locator, e: Partial<NewExpense>): Promise<void> {
  if (e.amount !== undefined) await drawer.getByLabel("Amount", { exact: true }).fill(e.amount);
  if (e.currency) await drawer.getByLabel("Currency").selectOption(e.currency);
  if (e.date) await fillDate(drawer, "Date", e.date);
  if (e.vendor !== undefined) await drawer.getByLabel("Vendor").fill(e.vendor);
  if (e.project) await drawer.getByLabel("Project").selectOption({ label: e.project });
  if (e.allocation) await drawer.getByRole("radio", { name: e.allocation, exact: true }).check();
  for (const [project, pct] of Object.entries(e.custom ?? {})) await drawer.getByRole("group", { name: "Custom" }).getByLabel(project, { exact: true }).fill(pct);
  if (e.paidBy) await drawer.getByLabel("Paid by").selectOption({ label: e.paidBy });
  if (e.category !== undefined) await drawer.getByLabel("Category").fill(e.category);
  if (e.receipt) await drawer.getByLabel("Receipt").setInputFiles(e.receipt);
  if (e.repeat) await drawer.getByLabel("Repeat").selectOption({ label: e.repeat });
  if (e.amortize) await drawer.getByLabel("Amortize").check();
}

/** Expenses → Add → fill → Save, back on the list. */
export async function addExpense(page: Page, e: NewExpense): Promise<void> {
  await page.goto("/expenses");
  await page.getByRole("link", { name: "Add" }).click();
  const drawer = page.getByRole("dialog", { name: "Add" });
  await expect(drawer).toBeVisible();
  await fillExpense(drawer, e);
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(drawer).toHaveCount(0);
}

/** "$1,234.56" or "−$12.00" → cents, for comparing totals before and after. */
export function cents(text: string): number {
  const m = /(−|-)?[^\d]*([\d,]+)\.(\d{2})/.exec(text);
  if (!m) throw new Error(`No amount in ${text}`);
  const value = Number((m[2] ?? "0").replace(/,/g, "")) * 100 + Number(m[3]);
  return m[1] ? -value : value;
}

/** An ISO day `months` months before `iso`, same day of month (clamped). */
export function monthsBefore(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) - months;
  const yy = Math.floor(total / 12);
  const mm = (total % 12) + 1;
  const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  return `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** Today in the workspace timezone the helpers create (Europe/Paris). */
export function todayInParis(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "Oct 6" this year, "Oct 6, 2025" other years: the table's date format. */
export function shortDate(iso: string, today = todayInParis()): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const sameYear = iso.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(date);
}

/** A 1×1 PNG, for receipts. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
