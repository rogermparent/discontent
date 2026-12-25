"use client";

import { ask } from "../pwa/offlineSession";

/*
 * What this device keeps, for Settings › On this device: counted by the worker
 * (`sw.js`, "kept-here"), and the browser's own word on the room there is.
 */

export interface KeptKind {
  count: number;
  bytes: number;
  /** When the oldest and newest copy were kept, where they say. */
  oldest: number | null;
  newest: number | null;
}

export type KeptKinds = Record<
  "library" | "search" | "saved" | "taken" | "pages" | "files" | "shell",
  KeptKind
>;

export interface Room {
  used?: number;
  allowed?: number;
  /** The browser promised not to clear it. */
  promised?: boolean;
}

/** Undefined where no worker of this build answers. */
export async function readKept(): Promise<KeptKinds | undefined> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return undefined;
  const answer = await ask<{ kinds: KeptKinds | null }>(
    worker,
    { type: "kept-here" },
    60_000,
  );
  return answer?.kinds ?? undefined;
}

export async function readRoom(): Promise<Room> {
  const storage = navigator.storage;
  const [room, promised] = await Promise.all([
    storage?.estimate?.().catch(() => undefined),
    storage?.persisted?.().catch(() => undefined),
  ]);
  return { used: room?.usage, allowed: room?.quota, promised };
}
