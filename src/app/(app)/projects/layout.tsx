import type { ReactNode } from "react";
import { requireSection } from "@/lib/access";

export default async function ProjectsLayout({ children }: { children: ReactNode }) {
  await requireSection("projects");
  return children;
}
