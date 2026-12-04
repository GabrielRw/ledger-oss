import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import styles from "./Button.module.css";

type Variant = "secondary" | "primary" | "link" | "icon";

type Common = {
  variant?: Variant;
  icon?: IconName;
  children?: ReactNode;
  className?: string;
};

type ButtonProps = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">;
/** `native`: a plain link for routes that redirect off-site (OAuth starts, downloads), which client navigation can't follow. */
type LinkProps = Common & { href: string; title?: string; native?: boolean };

function classes(variant: Variant, className?: string) {
  return [styles.button, styles[variant], className].filter(Boolean).join(" ");
}

/** One primary button per view. Icon-only buttons need a `title` (tooltip). */
export function Button({ variant = "secondary", icon, children, className, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={classes(variant, className)} {...rest}>
      {icon ? <Icon name={icon} size={14} /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = "secondary", icon, children, className, href, title, native }: LinkProps) {
  if (native) {
    return (
      <a href={href} className={classes(variant, className)} title={title}>
        {icon ? <Icon name={icon} size={14} /> : null}
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes(variant, className)} title={title}>
      {icon ? <Icon name={icon} size={14} /> : null}
      {children}
    </Link>
  );
}
