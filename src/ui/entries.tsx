import type { ReactNode } from "react";
import type { Workspace } from "@/db/schema";
import { copy, names } from "@/lib/copy";
import { EMPTY, formatDate, formatMoney, type Locale } from "@/lib/format";
import type { EntryRow } from "@/lib/queries";
import { Badge, type BadgeVariant } from "./Badge";
import { Amount, type Row } from "./Page";

/** Entry status → badge, with the Copy deck's labels. */
export function entryBadge(status: EntryRow["status"]): { variant: BadgeVariant; label: string } {
  switch (status) {
    case "succeeded":
      return { variant: "success", label: copy.revenue.succeeded };
    case "refunded":
      return { variant: "neutral", label: copy.revenue.refunded };
    case "disputed":
      return { variant: "danger", label: copy.revenue.disputed };
    case "failed":
      return { variant: "danger", label: copy.revenue.failed };
    case "pending":
      return { variant: "neutral", label: copy.micro.expected };
  }
}

/** Where the money came from, as the store or provider calls itself. */
export function sourceLabel(e: Pick<EntryRow, "store" | "provider" | "connectionLabel">): string {
  if (e.store && names.stores[e.store]) return names.stores[e.store] as string;
  return e.provider === "stripe" ? names.stripe : e.connectionLabel;
}

export function entryAmount(e: EntryRow, workspace: Workspace): ReactNode {
  const locale = workspace.locale as Locale;
  return <Amount value={formatMoney(e.gross, e.currency, locale)} code={e.currency !== workspace.baseCurrency ? e.currency : null} />;
}

export function entryRows(entries: EntryRow[], workspace: Workspace, hrefFor: (e: EntryRow) => string): Row[] {
  const locale = workspace.locale as Locale;
  return entries.map((e) => {
    // A late entry for a closed month shows as an Adjustment where it counts (UF-27).
    const badge = e.adjustedFrom ? { variant: "warning" as const, label: copy.reports.adjustment } : entryBadge(e.status);
    return {
      key: e.id,
      href: hrefFor(e),
      cells: [
        entryAmount(e, workspace),
        <Badge key="s" variant={badge.variant}>
          {badge.label}
        </Badge>,
        e.projectName ?? <span className="empty">{EMPTY}</span>,
        sourceLabel(e),
        e.description ?? "",
        formatDate(e.occurredAt, { locale, timeZone: workspace.timezone }),
      ],
    };
  });
}

/** Query-string helper that keeps the other filters. */
export function withParams(path: string, current: Record<string, string | undefined>, changes: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...changes })) if (v) params.set(k, v);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export const copyDeck = copy;
