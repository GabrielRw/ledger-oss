"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { authClient } from "@/lib/auth-client";
import { copy } from "@/lib/copy";
import { Icon } from "@/ui/Icon";
import { Menu } from "./Menu";
import styles from "./Shell.module.css";

export type ShellWorkspace = { id: string; name: string };
export type ShellUser = { name: string; email: string };

type Props = {
  workspace: ShellWorkspace;
  workspaces: ShellWorkspace[];
  user: ShellUser;
  /** The owner's: partners and accountants have no Settings. */
  settings: boolean;
};

function initial(text: string): string {
  return (text.trim()[0] ?? "?").toUpperCase();
}

export function TopBar({ workspace, workspaces, user, settings }: Props) {
  return (
    <header className={styles.topbar}>
      <WorkspaceSwitcher current={workspace} all={workspaces} />
      <SearchBox />
      <div className={styles.topbarRight}>
        <AvatarMenu user={user} settings={settings} />
      </div>
    </header>
  );
}

function WorkspaceSwitcher({ current, all }: { current: ShellWorkspace; all: ShellWorkspace[] }) {
  return (
    <Menu
      label={copy.settings.workspace}
      trigger={(props) => (
        <button type="button" className={styles.switcher} {...props}>
          <span className={styles.logo} aria-hidden="true">
            {initial(current.name)}
          </span>
          <span className={styles.switcherName}>{current.name}</span>
          <span className={styles.switcherChevron}>
            <Icon name="chevronDown" size={12} />
          </span>
        </button>
      )}
    >
      {all.map((w) => (
        <form key={w.id} action="/api/workspace/switch" method="post">
          <input type="hidden" name="workspaceId" value={w.id} />
          <button
            type="submit"
            role="menuitem"
            className={`${styles.menuItem} ${w.id === current.id ? styles.menuItemActive : ""}`}
          >
            {w.name}
          </button>
        </form>
      ))}
    </Menu>
  );
}

function SearchBox() {
  const ref = useRef<HTMLInputElement>(null);

  // Opens on "/" or ⌘K (DESIGN.md §6).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        ref.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={styles.search}>
      <span className={styles.searchIcon}>
        <Icon name="search" size={12} />
      </span>
      <input
        ref={ref}
        type="search"
        className={styles.searchInput}
        placeholder={copy.shell.search}
        aria-label={copy.shell.search}
        autoComplete="off"
      />
    </div>
  );
}

function AvatarMenu({ user, settings }: { user: ShellUser; settings: boolean }) {
  const router = useRouter();

  async function signOut() {
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  }

  return (
    <Menu
      label={user.email}
      align="right"
      trigger={(props) => (
        <button type="button" className={styles.avatarButton} title={user.email} aria-label={user.email} {...props}>
          {initial(user.name || user.email)}
        </button>
      )}
    >
      {settings ? (
        <Link href="/settings" role="menuitem" className={styles.menuItem}>
          {copy.shell.settings}
        </Link>
      ) : null}
      <button type="button" role="menuitem" className={styles.menuItem} onClick={signOut}>
        {copy.shell.signOut}
      </button>
    </Menu>
  );
}
