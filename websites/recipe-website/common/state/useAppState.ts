"use client";

import { useCallback, useSyncExternalStore } from "react";
import { appState, type StateKind } from "./appState";

/**
 * One value of the app's stored state, as `useState`: current everywhere it
 * is shown, other windows included. Undefined on the server, in the first
 * render of a page the server rendered, and when nothing is kept.
 */
export function useAppState<T>(
  kind: StateKind<T>,
  about = "",
): [T | undefined, (value: T | undefined) => void] {
  const value = useSyncExternalStore(
    useCallback(
      (listener) => appState().subscribe(kind, about, listener),
      [kind, about],
    ),
    () => appState().get(kind, about),
    () => undefined,
  );
  const set = useCallback(
    (next: T | undefined) => appState().set(kind, about, next),
    [kind, about],
  );
  return [value, set];
}
