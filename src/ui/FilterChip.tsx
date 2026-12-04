"use client";

import Link from "next/link";
import { ChipBody, chipClass } from "./Page";
import { Menu } from "./shell/Menu";
import shell from "./shell/Shell.module.css";

export type ChipOption = { key: string; label: string; href: string };

/** A filter chip that opens a menu of links. Date ranges use `RangeChip` and its date range popover instead. */
export function FilterChip({ label, value, options, active }: { label?: string; value: string; options: ChipOption[]; active: string }) {
  return (
    <Menu
      label={label ?? value}
      trigger={(props) => (
        <button type="button" className={chipClass} {...props}>
          <ChipBody label={label} value={value} />
        </button>
      )}
    >
      {options.map((o) => (
        <Link key={o.key} href={o.href} role="menuitem" className={`${shell.menuItem} ${o.key === active ? shell.menuItemActive : ""}`} scroll={false}>
          {o.label}
        </Link>
      ))}
    </Menu>
  );
}
