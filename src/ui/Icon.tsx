import {
  Binoculars,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleX,
  Info,
  Plus,
  Search,
  Settings,
  X,
  type LucideProps,
} from "lucide-react";

/** DESIGN.md §6 Icons: 12 inline, 14 in buttons, 16 for ‹ ›. Stroke 1.5, currentColor. */
export const icons = {
  chevronDown: ChevronDown,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  info: Info,
  plus: Plus,
  settings: Settings,
  binoculars: Binoculars,
  circleX: CircleX,
  search: Search,
  check: Check,
  x: X,
} as const;

export type IconName = keyof typeof icons;

type Props = Omit<LucideProps, "size" | "strokeWidth"> & {
  name: IconName;
  size?: 12 | 14 | 16;
};

export function Icon({ name, size = 12, ...rest }: Props) {
  const Cmp = icons[name];
  return <Cmp size={size} strokeWidth={1.5} aria-hidden="true" focusable="false" {...rest} />;
}
