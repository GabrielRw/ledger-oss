import type { ReactNode } from "react";
import { requireSection } from "@/lib/access";
import { copy } from "@/lib/copy";
import { Sidebar, WithSidebar } from "@/ui/shell/Sidebar";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  await requireSection("settings");
  return (
    <WithSidebar
      sidebar={
        <Sidebar
          title={copy.shell.settings}
          items={[
            { href: "/settings/sources", label: copy.settings.sources },
            { href: "/settings/workspace", label: copy.settings.workspace },
            { href: "/settings/partners", label: copy.settings.partners },
            { href: "/settings/rules", label: copy.settings.rules },
            { href: "/settings/security", label: copy.settings.security },
            { href: "/settings/data", label: copy.settings.data },
          ]}
        />
      }
    >
      {children}
    </WithSidebar>
  );
}
