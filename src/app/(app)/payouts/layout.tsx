import type { ReactNode } from "react";
import { requireSection } from "@/lib/access";

export default async function PayoutsLayout({ children }: { children: ReactNode }) {
  await requireSection("payouts");
  return children;
}
