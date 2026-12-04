import { SUPPORTED_CURRENCIES, SUPPORTED_TIMEZONES } from "./workspace";

export type WorkspaceFields = "name" | "currency" | "timezone";

export type WorkspaceFormState = {
  invalid?: Partial<Record<WorkspaceFields, true>>;
  saved?: true;
};

export type WorkspaceInput = { name: string; currency: string; timezone: string };

/** Shared by UF-01 (create) and Settings → Workspace (edit). */
export function validateWorkspaceInput(form: FormData): {
  values: WorkspaceInput;
  invalid: NonNullable<WorkspaceFormState["invalid"]>;
} {
  const name = String(form.get("name") ?? "").trim();
  const currency = String(form.get("currency") ?? "")
    .trim()
    .toUpperCase();
  const timezone = String(form.get("timezone") ?? "").trim();
  const invalid: NonNullable<WorkspaceFormState["invalid"]> = {};
  if (name.length === 0 || name.length > 80) invalid.name = true;
  if (!SUPPORTED_CURRENCIES.includes(currency)) invalid.currency = true;
  if (!SUPPORTED_TIMEZONES.includes(timezone)) invalid.timezone = true;
  return { values: { name, currency, timezone }, invalid };
}
