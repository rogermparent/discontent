"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { TodoChange, WaitingChange } from "../controller/changes";

/**
 * The changes that wait on this device (`controller/changes.ts`), in its own
 * storage, so closing the app loses none. Another tab sees them too.
 */
const KEY = "todo-waiting";
const listeners = new Set<() => void>();
/** Where storage is blocked, they last as long as the page. */
let fallback = "[]";

function text(): string {
  try {
    return localStorage.getItem(KEY) ?? "[]";
  } catch {
    return fallback;
  }
}

function parsed(from: string): WaitingChange[] {
  try {
    const found: unknown = JSON.parse(from);
    return Array.isArray(found) ? (found as WaitingChange[]) : [];
  } catch {
    return [];
  }
}

export const readWaiting = (): WaitingChange[] => parsed(text());

function write(changes: WaitingChange[]) {
  fallback = JSON.stringify(changes);
  try {
    if (changes.length > 0) localStorage.setItem(KEY, fallback);
    else localStorage.removeItem(KEY);
  } catch {
    /* `fallback` has them. */
  }
  listeners.forEach((changed) => changed());
}

export function holdChange(change: TodoChange, at = Date.now()): void {
  write([
    ...readWaiting(),
    { ...change, id: `${Date.now()}-${Math.random()}`, at },
  ]);
}

/**
 * What was answered on an alert while the app was out of reach: a service
 * worker has no such storage and leaves it here (`sw-due.js` of the site).
 */
const ANSWERS = "due-answers";
export async function holdAnswers(): Promise<void> {
  if (typeof caches === "undefined" || !(await caches.has(ANSWERS))) return;
  const cache = await caches.open(ANSWERS);
  for (const request of await cache.keys()) {
    const answer = await cache.match(request);
    /* Another tab may have been first. */
    if (!(await cache.delete(request)) || !answer) continue;
    const { at, change } = (await answer.json()) as {
      at: number;
      change: TodoChange;
    };
    holdChange(change, at);
  }
}

/** The lists have it. It goes on showing until the page has read them again. */
export function markSent(id: string): void {
  write(
    readWaiting().map((one) => (one.id === id ? { ...one, sent: true } : one)),
  );
}

export function dropWaiting(which: (change: WaitingChange) => boolean): void {
  const all = readWaiting();
  const left = all.filter((one) => !which(one));
  if (left.length < all.length) write(left);
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

export function useWaiting(): WaitingChange[] {
  const found = useSyncExternalStore(subscribe, text, () => "[]");
  return useMemo(() => parsed(found), [found]);
}

/** An id as the server makes them (a lowercase ULID), made here. */
export function newTodoId(): string {
  const digits = "0123456789abcdefghjkmnpqrstvwxyz";
  let time = Date.now();
  let id = "";
  for (let place = 0; place < 10; place++) {
    id = digits[time % 32] + id;
    time = Math.floor(time / 32);
  }
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
    id += digits[byte % 32];
  }
  return id;
}
