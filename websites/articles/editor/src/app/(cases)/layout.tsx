import type { ReactNode } from "react";
import { EditorFrame } from "@/components/EditorFrame";

export default function CasesLayout({ children }: { children: ReactNode }) {
  return <EditorFrame wide>{children}</EditorFrame>;
}
