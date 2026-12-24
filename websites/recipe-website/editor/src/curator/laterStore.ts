"use client";

/**
 * 71h (65 e08): "Later" remembered between visits. One at a time keeps, in
 * this browser, which held changes were put off, so the next walk starts
 * with what hasn't been looked at and offers the later ones at its end.
 *
 * Only marks: nothing is decided, and a cleared browser loses no change. A
 * change is named by the run that held it and its call, since every run
 * numbers its own calls ("call_plan_6"). A mark goes once its change is no
 * longer waiting (`rememberLater`'s `waiting`).
 */
import { useSyncExternalStore } from "react";
import type {
  WaitingItem,
  WaitingLine,
} from "recipe-editor/controller/agent/waiting";

export const LATER_STORAGE_KEY = "recipe-curator-later";
const CHANGED = "recipe-curator-later-changed";

const NONE: ReadonlySet<string> = new Set();

/** One held change's name across runs. */
export function heldKey(item: {
  call: Pick<WaitingItem["call"], "job" | "id">;
}): string {
  return `${item.call.job}:${item.call.id}`;
}

/** Every change still waiting, by `heldKey`. */
export function waitingKeys(lines: readonly WaitingLine[]): Set<string> {
  return new Set(lines.flatMap((line) => line.items.map(heldKey)));
}

function parse(raw: string | null): ReadonlySet<string> {
  if (!raw) return NONE;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? new Set(value.filter((each) => typeof each === "string"))
      : NONE;
  } catch {
    return NONE;
  }
}

/* The last read, so an unchanged store answers the same set each render. */
let last: { raw: string | null; marks: ReadonlySet<string> } = {
  raw: null,
  marks: NONE,
};

/** What was put off in this browser; none where it can't be read. */
export function readLater(): ReadonlySet<string> {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(LATER_STORAGE_KEY);
  } catch {
    /* Storage refused: nothing is remembered. */
  }
  if (raw !== last.raw) last = { raw, marks: parse(raw) };
  return last.marks;
}

/** Put one off, and drop the marks of changes no longer `waiting`. */
export function rememberLater(key: string, waiting: ReadonlySet<string>): void {
  const kept = [...readLater()].filter((each) => waiting.has(each));
  const next = [...new Set([...kept, key])];
  try {
    window.localStorage.setItem(LATER_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* Full or refused: this walk still has it put off. */
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

/** The marks, kept current (another tab's too). */
export function useLater(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, readLater, () => NONE);
}
