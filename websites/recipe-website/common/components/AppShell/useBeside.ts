"use client";

import { useSyncExternalStore } from "react";
import { appShell } from "../../shell/appShell";
import { pairKind, type PairKind } from "../../shell/beside";
import { useShell } from "./useShell";

/** Narrower than this, half a window is less than a phone. */
const ROOM = "(min-width: 56.25rem)";
function subscribeRoom(listener: () => void) {
  const query = window.matchMedia(ROOM);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export type SideBySide = {
  /** The tab's id: each has its own. */
  tab: string;
  /** What the page in front is. */
  front: PairKind;
  /** The page beside it, "" with none picked; null while there is none. */
  beside: string | null;
};

/**
 * Whether two pages can be side by side here, and what is: null outside the
 * installed app's window, in a narrow one, and with any page in front but a
 * plan or a recipe.
 */
export function useSideBySide(): SideBySide | null {
  const shell = useShell();
  const room = useSyncExternalStore(
    subscribeRoom,
    () => window.matchMedia(ROOM).matches,
    () => false,
  );
  if (!shell || !room) return null;
  const page = shell.pages.find(({ id }) => id === shell.active);
  const front = page ? pairKind(page.url) : null;
  return front && { tab: shell.active, front, beside: shell.beside };
}

export const openBeside = (address: string) => appShell()?.setBeside(address);
export const closeBeside = () => appShell()?.setBeside(null);
