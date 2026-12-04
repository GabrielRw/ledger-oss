import type { Connection } from "@/db/schema";
import { copy } from "@/lib/copy";
import type { BadgeVariant } from "./Badge";

/** Connection state → badge, with the Copy deck's Sources words. */
export function connectionBadge(status: Connection["status"]): { variant: BadgeVariant; label: string } {
  switch (status) {
    case "connected":
      return { variant: "success", label: copy.sources.connected };
    case "syncing":
      return { variant: "neutral", label: copy.sources.syncing };
    case "expired":
      return { variant: "warning", label: copy.sources.expired };
    case "error":
      return { variant: "danger", label: copy.sources.error };
  }
}
