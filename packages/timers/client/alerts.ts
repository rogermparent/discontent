"use client";

/**
 * Whether this device is told when a timer ends though the app is closed: a
 * push subscription of its browser, which the server has too.
 */
import { useEffect, useSyncExternalStore } from "react";
import { TIMERS_ADDRESS } from "./store";

export type Alerts =
  | "on"
  | "off"
  /** Said no to in the browser, and only to be allowed again there. */
  | "blocked"
  /** This browser, or this address, can't. */
  | "none";

const canAlert = () =>
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

const subscription = async () =>
  (await navigator.serviceWorker.getRegistration())?.pushManager
    .getSubscription()
    .catch(() => null);

const say = (method: "PUT" | "DELETE", body: object) =>
  fetch(TIMERS_ADDRESS, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });

/** Made with this key, and not one the server no longer has. */
function isFor(found: PushSubscription, key: string): boolean {
  const made = found.options.applicationServerKey;
  if (!made) return true;
  const bytes = String.fromCharCode(...new Uint8Array(made));
  return (
    btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") ===
    key
  );
}

async function look(key: string): Promise<Alerts> {
  if (!canAlert()) return "none";
  if (Notification.permission === "denied") return "blocked";
  const found = await subscription();
  if (!found || Notification.permission !== "granted") return "off";
  if (!isFor(found, key)) {
    await found.unsubscribe();
    return "off";
  }
  /* Said again each time, for a server that has lost it. */
  const { ok } = await say("PUT", found.toJSON());
  return ok ? "on" : "off";
}

async function turnOn(key: string): Promise<Alerts> {
  const allowed = await Notification.requestPermission();
  if (allowed === "denied") return "blocked";
  if (allowed !== "granted") return "off";
  const { pushManager } = await navigator.serviceWorker.ready;
  const found = await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  const { ok } = await say("PUT", found.toJSON());
  if (!ok) throw new Error("The app didn’t take it.");
  return "on";
}

/** Before signing out, too: this device is told nothing any more. */
export async function turnOffAlerts(): Promise<void> {
  if (!canAlert()) return;
  const found = await subscription();
  if (!found) return;
  await say("DELETE", { endpoint: found.endpoint }).catch(() => {});
  await found.unsubscribe();
}

interface Here {
  alerts?: Alerts;
  problem?: string;
  pending?: boolean;
}
/* One device, however many places on a page show it. */
let here: Here = {};
const listeners = new Set<() => void>();
function set(next: Here) {
  here = next;
  listeners.forEach((changed) => changed());
}
function subscribe(changed: () => void) {
  listeners.add(changed);
  return () => void listeners.delete(changed);
}
const NOTHING: Here = {};

function act(run: () => Promise<Alerts>) {
  set({ ...here, pending: true, problem: undefined });
  run().then(
    (alerts) => set({ alerts }),
    () =>
      set({
        alerts: here.alerts,
        problem: "That didn’t work. Is this device online?",
      }),
  );
}

let looked: string | undefined;

export function useAlerts(key?: string) {
  const found = useSyncExternalStore(
    subscribe,
    () => here,
    () => NOTHING,
  );
  useEffect(() => {
    if (!key || looked === key) return;
    looked = key;
    look(key).then(
      (alerts) => set({ alerts }),
      () => (looked = undefined),
    );
  }, [key]);
  return {
    ...found,
    turnOn: () => key && act(() => turnOn(key)),
    turnOff: () => act(() => turnOffAlerts().then(() => "off" as const)),
  };
}
