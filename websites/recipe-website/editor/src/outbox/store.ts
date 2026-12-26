"use client";

import { ulid } from "@discontent/cms/util/ulid";
import type {
  AwayChange,
  AwayResult,
  KeptChange,
  SentChange,
} from "recipe-website-common/util/awayChanges";

/*
 * The changes made while the editor is out of reach, on this device
 * (`docs/away-changes.md`): IndexedDB `recipe-outbox`, with what waits
 * (`waiting`) and, for a week, what became of the last ones sent (`sent`).
 * The service worker's `public/sw-outbox.js` opens the same database with the
 * same names; change them together.
 *
 * Nothing stands in where IndexedDB is refused: a change this browser can't
 * keep is said to have failed, never "kept".
 */

export const OUTBOX_DB = "recipe-outbox";
const VERSION = 1;
/** Tabs and the worker say "something changed" here. */
const CHANNEL = "recipe-outbox";
export const OUTBOX_SYNC_TAG = "recipe-outbox";
export const OUTBOX_LOCK = "recipe-outbox";
/** Set once a change was kept here, for browsers with no `databases()`. */
const KEPT_FLAG = "recipe-outbox-kept";

/** How many sent changes are remembered, and for how long. */
export const SENT_LIMIT = 20;
export const SENT_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export interface OutboxState {
  /** Oldest first. */
  waiting: KeptChange[];
  /** Newest first. */
  sent: SentChange[];
}

/** What an `updateOutbox` writes. */
export interface OutboxWrites {
  keep?: KeptChange[];
  drop?: string[];
  tell?: SentChange[];
  forget?: string[];
}

function promised<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OUTBOX_DB, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ["waiting", "sent"]) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: "id" });
        }
      }
    };
    request.onsuccess = () => {
      try {
        localStorage.setItem(KEPT_FLAG, "1");
      } catch {
        /* `databases()` says. */
      }
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * Whether this browser has the database, without opening it, which would make
 * one: a page that never kept a change stores nothing.
 */
export async function outboxExists(): Promise<boolean> {
  try {
    if (indexedDB.databases) {
      return (await indexedDB.databases()).some(
        ({ name }) => name === OUTBOX_DB,
      );
    }
    return localStorage.getItem(KEPT_FLAG) === "1";
  } catch {
    return false;
  }
}

/** Read both stores and write what `change` answers, in one transaction. */
export async function updateOutbox(
  change: (state: OutboxState) => OutboxWrites,
): Promise<void> {
  const db = await open();
  try {
    const tx = db.transaction(["waiting", "sent"], "readwrite");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("aborted"));
    });
    const waiting = tx.objectStore("waiting");
    const sent = tx.objectStore("sent");
    const [before, told] = await Promise.all([
      promised<KeptChange[]>(waiting.getAll()),
      promised<SentChange[]>(sent.getAll()),
    ]);
    const writes = change(sorted(before, told));
    for (const kept of writes.keep ?? []) waiting.put(kept);
    for (const id of writes.drop ?? []) waiting.delete(id);
    for (const one of writes.tell ?? []) sent.put(one);
    for (const id of writes.forget ?? []) sent.delete(id);
    await done;
  } finally {
    db.close();
  }
}

function sorted(waiting: KeptChange[], sent: SentChange[]): OutboxState {
  return {
    waiting: waiting.sort((a, b) => (a.id < b.id ? -1 : 1)),
    sent: sent.sort((a, b) => b.at - a.at),
  };
}

/** Everything here; empty where nothing was ever kept. */
export async function readOutbox(): Promise<OutboxState> {
  let state: OutboxState = { waiting: [], sent: [] };
  if (!(await outboxExists())) return state;
  await updateOutbox((read) => {
    state = read;
    return {};
  });
  return state;
}

export function newChangeId(): string {
  return ulid().toLowerCase();
}

/**
 * Keep a change; it is on the device once this resolves. `instead` is one it
 * holds already: an edit saved again before it was sent.
 */
export async function keepChange(
  owner: string,
  change: AwayChange,
  id = newChangeId(),
  instead?: string,
): Promise<void> {
  await updateOutbox(() => ({
    keep: [{ id, at: Date.now(), owner, change }],
    ...(instead ? { drop: [instead] } : {}),
  }));
  announceOutbox();
  await requestOutboxSync();
}

/** What the store does with the editor's answer to `asked`. */
export function settle(
  state: OutboxState,
  asked: ReadonlySet<string>,
  results: readonly AwayResult[],
  now: number,
): Required<OutboxWrites> {
  const answers = new Map(results.map((result) => [result.id, result]));
  const keep: KeptChange[] = [];
  const drop: string[] = [];
  const tell: SentChange[] = [];
  for (const kept of state.waiting) {
    const answer = asked.has(kept.id) ? answers.get(kept.id) : undefined;
    if (answer?.state === "done") {
      drop.push(kept.id);
      tell.push({
        id: kept.id,
        at: now,
        said: answer.said,
        ...(kept.owner ? { owner: kept.owner } : {}),
        ...(answer.href ? { href: answer.href } : {}),
      });
    } else if (answer?.state === "refused") {
      keep.push({
        ...kept,
        why: answer.why,
        ...(answer.open ? { open: answer.open } : {}),
      });
    }
  }
  const forget = state.sent
    .filter((one) => !tell.some(({ id }) => id === one.id))
    .sort((a, b) => b.at - a.at)
    .filter(
      (one, i) =>
        i >= SENT_LIMIT - tell.length || now - one.at > SENT_MAX_AGE_MS,
    )
    .map(({ id }) => id);
  return { keep, drop, tell, forget };
}

/**
 * This device's changes are `owner`'s now: a share kept with nobody signed in
 * is theirs, and another account's changes go, as its shopping list's do.
 */
export async function claimOutbox(owner: string): Promise<void> {
  if (!(await outboxExists())) return;
  await updateOutbox(({ waiting, sent }) => ({
    keep: waiting
      .filter((kept) => !kept.owner)
      .map((kept) => ({ ...kept, owner })),
    drop: waiting
      .filter((kept) => kept.owner && kept.owner !== owner)
      .map(({ id }) => id),
    forget: sent
      .filter((one) => one.owner && one.owner !== owner)
      .map(({ id }) => id),
  }));
}

/** Everything goes: signing out. */
export async function clearOutbox(): Promise<void> {
  if (!(await outboxExists())) return;
  await updateOutbox(({ waiting, sent }) => ({
    drop: waiting.map(({ id }) => id),
    forget: sent.map(({ id }) => id),
  }));
  announceOutbox();
}

/** Tell this page, the other tabs and windows that something changed. */
export function announceOutbox(): void {
  window.dispatchEvent(new Event(CHANNEL));
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({ type: "changed" });
    channel.close();
  } catch {
    /* No channel: the others read again when they are shown. */
  }
}

/** Hears every change: this page's, another tab's and the worker's. */
export function onOutboxChange(listener: () => void): () => void {
  window.addEventListener(CHANNEL, listener);
  let channel: BroadcastChannel | undefined;
  try {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = listener;
  } catch {
    /* This page's own alone. */
  }
  return () => {
    window.removeEventListener(CHANNEL, listener);
    channel?.close();
  };
}

/** Ask the worker to send once online, the app closed or not (Chrome). */
export async function requestOutboxSync(): Promise<void> {
  try {
    const container = navigator.serviceWorker;
    if (!container?.controller) return;
    const reg = (await container.ready) as ServiceWorkerRegistration & {
      sync?: { register(tag: string): Promise<void> };
    };
    await reg.sync?.register(OUTBOX_SYNC_TAG);
  } catch {
    /* None: the app sends when it is opened. */
  }
}
