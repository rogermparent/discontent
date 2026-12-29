"use client";

import { ask } from "../pwa/offlineSession";
import { overnightHere } from "../pwa/overnight";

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

export interface Kept {
  kinds: KeptKinds;
  /** When the browser last had it all brought up to date by itself. */
  refreshed: number | null;
  /** Whether it will (`pwa/overnight.ts`). */
  overnight: "on" | "tab" | "never";
}

/** Undefined where no worker of this build answers. */
export async function readKept(): Promise<Kept | undefined> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return undefined;
  const [answer, overnight] = await Promise.all([
    ask<{ kinds: KeptKinds | null; refreshed?: number | null }>(
      worker,
      { type: "kept-here" },
      60_000,
    ),
    overnightHere(),
  ]);
  if (!answer?.kinds) return undefined;
  return {
    kinds: answer.kinds,
    refreshed: answer.refreshed ?? null,
    overnight,
  };
}

export async function readRoom(): Promise<Room> {
  const storage = navigator.storage;
  const [room, promised] = await Promise.all([
    storage?.estimate?.().catch(() => undefined),
    storage?.persisted?.().catch(() => undefined),
  ]);
  return { used: room?.usage, allowed: room?.quota, promised };
}
