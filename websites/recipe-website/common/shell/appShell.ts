import { createShell, type Shell, type ShellConfig } from "./shell";

let config: (() => ShellConfig) | null = null;
let shell: Shell | null = null;

/**
 * What this app's shell is: the editor and the export site each say it once,
 * in the module their shell components are imported through
 * (`src/pwa/shell.ts`).
 */
export function defineShell(make: () => ShellConfig): void {
  config = make;
}

/** The document's one shell (70b); null on the server. */
export function appShell(): Shell | null {
  if (typeof window === "undefined" || !config) return null;
  shell ??= createShell(window, config());
  return shell;
}
