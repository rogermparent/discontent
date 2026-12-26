"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import type { BesidePageProps } from "recipe-website-common/components/AppShell/Beside";
import { ShellProvider } from "recipe-website-common/components/AppShell/ShellProvider";

/* The pages it can draw are a lot of code for something most visits never
 * open. */
const EditorBesidePage = dynamic<BesidePageProps>(
  () => import("./EditorBesidePage").then((module) => module.EditorBesidePage),
  { ssr: false },
);

/** The shell, with what draws a page beside another here. */
export function AppShellProvider({ children }: { children: ReactNode }) {
  return (
    <ShellProvider BesidePage={EditorBesidePage}>{children}</ShellProvider>
  );
}
