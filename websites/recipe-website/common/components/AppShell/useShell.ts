"use client";

import { useSyncExternalStore } from "react";
import type { ShellSnapshot } from "../../shell/shell";
import { appShell } from "../../shell/appShell";

const subscribe = (listener: () => void) =>
  appShell()?.subscribe(listener) ?? (() => undefined);

/** The shell as it stands; null on the server and in a browser tab. */
export function useShell(): ShellSnapshot | null {
  return useSyncExternalStore(
    subscribe,
    () => appShell()?.getSnapshot() ?? null,
    () => null,
  );
}

/** A second window is a desktop thing: a phone would open a browser. */
const DESKTOP = "(hover: hover) and (pointer: fine)";
function subscribeDesktop(listener: () => void) {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function useDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP).matches,
    () => false,
  );
}

/** What a tab is called: its title once it has said one. */
export const tabName = (tab: { title: string; url: string }) =>
  tab.title || tab.url;
