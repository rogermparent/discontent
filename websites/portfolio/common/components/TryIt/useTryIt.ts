"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  edit,
  initialState,
  parseState,
  putBack,
  save,
  type Samples,
  type TryState,
} from "./model";
import type { Kind } from "./kinds";

/*
 * The visitor's changes, in this tab's sessionStorage and nowhere else.
 *
 * The same mechanism as the index's filter (`Index/SearchContext.tsx`): the
 * snapshot is the raw string, so it is stable between renders, "" on the
 * server, and it survives opening a case study and coming back. A browser that
 * refuses storage keeps the changes in memory until the page is left.
 */

const EVENT = "portfolio-try-it";
const KEY = "try-it";

let memory = "";

function read(): string {
  try {
    return sessionStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function write(value: string) {
  memory = value;
  try {
    if (value) sessionStorage.setItem(KEY, value);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Kept in memory above.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

export function useTryIt(samples: Samples) {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const initial = useMemo(() => initialState(samples), [samples]);
  const state = useMemo(
    () => parseState(raw, initial) ?? initial,
    [raw, initial],
  );

  const update = useCallback(
    (change: (current: TryState) => TryState) => {
      // From storage rather than this render's state, so two changes in one
      // tick both land.
      const current = parseState(read(), initial) ?? initial;
      const next = change(current);
      if (next !== current) write(JSON.stringify(next));
    },
    [initial],
  );

  return {
    state,
    setKind: (kind: Kind) => update((current) => ({ ...current, kind })),
    edit: (field: string, value: string) =>
      update((current) => edit(current, current.kind, field, value)),
    save: () => update((current) => save(current, current.kind)),
    putBack: (index: number) =>
      update((current) => putBack(current, current.kind, index)),
    startOver: () => write(""),
  };
}
