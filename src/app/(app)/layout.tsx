import type { ReactNode } from "react";
import { currentAccess } from "@/lib/access";
import { listWorkspaces } from "@/lib/workspace";
import { MicroBanners } from "@/ui/shell/MicroBanners";
import { NoticeBanners } from "@/ui/shell/NoticeBanners";
import { Nav } from "@/ui/shell/Nav";
import { TopBar } from "@/ui/shell/TopBar";
import { ToastHost } from "@/ui/ToastHost";
import styles from "@/ui/shell/Shell.module.css";

/**
 * Every app screen: verified session, a workspace, then the shell.
 * No session → sign in. No workspace → UF-01's workspace step.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { session, workspace, access } = await currentAccess();
  const workspaces = await listWorkspaces(session.user.id);

  return (
    <div className={styles.shell}>
      <TopBar
        workspace={{ id: workspace.id, name: workspace.name }}
        workspaces={workspaces.map((w) => ({ id: w.id, name: w.name }))}
        user={{ name: session.user.name, email: session.user.email }}
        settings={access.sections.has("settings")}
      />
      <Nav sections={[...access.sections]} />
      {/* The micro-entreprise is the owner's business: partners don't see its banners. */}
      {access.role !== "cofounder" ? <MicroBanners workspace={workspace} owner={workspace.role === "owner"} /> : null}
      {/* UF-37: what the owner has to fix or do. */}
      {workspace.role === "owner" ? <NoticeBanners workspace={workspace} /> : null}
      {children}
      <ToastHost />
    </div>
  );
}
