import type { ReactNode } from "react";
import { copy } from "@/lib/copy";
import { requireSection } from "@/lib/access";
import { Full, Sidebar, WithSidebar } from "@/ui/shell/Sidebar";

/** Reports: the months alone, or with Declarations and Revenue log in micro mode (DESIGN.md §7). */
export default async function ReportsLayout({ children }: { children: ReactNode }) {
  const { workspace, access } = await requireSection("reports");
  // Partners see their statements only; micro-entreprise reports are the owner's (and the accountant's).
  if (workspace.regime !== "micro_fr" || access.role === "cofounder") return <Full>{children}</Full>;
  return (
    <WithSidebar
      sidebar={
        <Sidebar
          title={copy.shell.reports}
          items={[
            { href: "/reports", label: copy.filters.monthly },
            { href: "/reports/declarations", label: copy.micro.declarations },
            { href: "/reports/revenue-log", label: copy.micro.revenueLog },
          ]}
        />
      }
    >
      {children}
    </WithSidebar>
  );
}
