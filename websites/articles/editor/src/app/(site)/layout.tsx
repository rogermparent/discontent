import type { ReactNode } from "react";
import { EditorFrame } from "@/components/EditorFrame";

export default function SiteLayout({ children }: { children: ReactNode }) {
  return <EditorFrame>{children}</EditorFrame>;
}
