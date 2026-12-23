"use client";

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from "react";

/**
 * 70c: where a page keeps what the reader was in the middle of, so the
 * installed editor can bring it back: the step in the cook view, a typed
 * ask, a half-done walkthrough. The app's shell provides it
 * (`editor/src/pwa/ShellProvider.tsx`). In a browser tab, in the export site
 * and on the server there is none, and pages behave as they always have.
 */
export interface Keeper {
  /** The value kept under `name`, or undefined (none, or out of date). */
  read(name: string): unknown;
  /** Keep `value`, for `forMs` or for good; undefined forgets it. */
  write(name: string, value: unknown, forMs?: number): void;
}

export interface PageKeeper {
  /** This page's own, at this place in its history. */
  page: Keeper;
  /** The window's, whatever page it shows. */
  window: Keeper;
}

export const PageKeeperContext = createContext<PageKeeper | null>(null);

export function usePageKeeper(): PageKeeper | null {
  return useContext(PageKeeperContext);
}

/** D5: how long half-done work in the kitchen is still today's. */
export const HALF_DAY_MS = 12 * 60 * 60_000;

/**
 * Keeps `value` (anything JSON holds) while it changes, and calls `restore`
 * once with what was kept, before the page paints: when it mounts on a place
 * the reader comes back to, or, on a page the server rendered, as soon as
 * the shell is up. Something the reader changed before that stands.
 * `restore` checks what it is given: another version of the app wrote it.
 */
export function useKeptState(
  name: string,
  value: unknown,
  restore: (kept: unknown) => void,
  {
    scope = "page",
    forMs,
    merges = false,
  }: {
    scope?: keyof PageKeeper;
    forMs?: number;
    /** `restore` adds to what is there, so it is called whatever that is. */
    merges?: boolean;
  } = {},
): void {
  const keeper = usePageKeeper()?.[scope];
  const text = JSON.stringify(value);
  /* What the store is known to hold: at first, what the page starts with,
   * which must never overwrite what is about to be restored. */
  const known = useRef(text);
  /* What was brought back is as old as it was: writing it again would make
   * it new. */
  const broughtBack = useRef<string>(undefined);

  const bringBack = useEffectEvent((from: Keeper) => {
    if (text !== known.current && !merges) return;
    const kept = from.read(name);
    if (kept === undefined) return;
    broughtBack.current = JSON.stringify(kept);
    restore(kept);
  });
  useLayoutEffect(() => {
    if (keeper) bringBack(keeper);
  }, [keeper, name]);

  const keep = useEffectEvent((to: Keeper) => {
    if (text === known.current) return;
    known.current = text;
    const same = text === broughtBack.current;
    broughtBack.current = undefined;
    if (same) return;
    to.write(name, value, forMs);
  });
  useEffect(() => {
    if (keeper) keep(keeper);
  }, [keeper, name, text]);
}
