import type { ReactNode } from "react";
import { copy } from "@/lib/copy";
import { requireSection } from "@/lib/access";
import { countUnmapped } from "@/lib/queries";
import { Sidebar, WithSidebar } from "@/ui/shell/Sidebar";
import { tracksReceipts } from "@/lib/basis";

export default async function RevenueLayout({ children }: { children: ReactNode }) {
  const { workspace } = await requireSection("revenue");
  const unmapped = await countUnmapped(workspace.id);
  return (
    <WithSidebar
      sidebar={
        <Sidebar
          title={copy.shell.revenue}
          items={[
            { href: "/revenue", label: copy.revenue.transactions },
            { href: "/revenue/subscriptions", label: copy.revenue.subscriptions },
            { href: "/revenue/unmapped", label: copy.revenue.unmapped, count: unmapped },
            // Counting by received date (micro mode, or a company's Basis), store sales wait for their payment.
            ...(tracksReceipts(workspace) ? [{ href: "/revenue/expected", label: copy.micro.expected }] : []),
          ]}
        />
      }
    >
      {children}
    </WithSidebar>
  );
}
