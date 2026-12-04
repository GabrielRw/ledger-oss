import type { ReactNode } from "react";
import { requireSection } from "@/lib/access";
import { copy } from "@/lib/copy";
import { Sidebar, WithSidebar } from "@/ui/shell/Sidebar";

export default async function ExpensesLayout({ children }: { children: ReactNode }) {
  await requireSection("expenses");
  return (
    <WithSidebar
      sidebar={
        <Sidebar
          title={copy.shell.expenses}
          items={[
            { href: "/expenses", label: copy.shell.expenses },
            { href: "/expenses/recurring", label: copy.expenses.recurring },
            { href: "/expenses/rules", label: copy.expenses.rules },
            { href: "/expenses/import", label: copy.expenses.import },
          ]}
        />
      }
    >
      {children}
    </WithSidebar>
  );
}
