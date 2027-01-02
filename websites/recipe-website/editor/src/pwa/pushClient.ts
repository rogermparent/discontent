"use client";

/*
 * 69n: the page's side of push notifications — this browser's push
 * subscription, through the service worker's registration (64b), and the
 * editor's `/api/push/*` routes. Shared by Settings › Notifications, the
 * kitchen timers (`TimerPush.tsx`) and the sign-out controls
 * (`offlineSession.ts`'s `prepareSignOut`).
 *
 * A browser gets push only in a secure context with a service worker: the
 * editor's HTTPS address (the installed app), never plain
 * `http://<host>:3000`.
 */

import type { PushKinds } from "recipe-editor/controller/push/kinds";
import type { DinnerMeal } from "recipe-website-common/util/dinnerCalls";
import { closeTimerNotifications } from "./timerNotifications";

export interface PushDeviceInfo {
  id: string;
  label: string;
  kinds: PushKinds;
  createdAt: number;
}

/** What the page uses of the worker's registration. */
type PushRegistration = Pick<ServiceWorkerRegistration, "pushManager"> & {
  active?: Pick<ServiceWorker, "postMessage"> | null;
};

/** What a spec puts on `window` for the page to use instead (TEST_MODE only). */
interface PushTestSeam {
  registration?: PushRegistration;
  /**
   * The permission the page sees and is given on asking. Headless Chromium
   * reports "denied" whatever the context granted, so a spec says it here.
   */
  permission?: NotificationPermission;
}

declare global {
  interface Window {
    __recipePushTest?: PushTestSeam;
  }
}

let testSeam = false;

/**
 * Test-only: a page rendered under TEST_MODE (its server says so) may use
 * `window.__recipePushTest` — a stand-in registration whose push manager
 * subscribes without a push service. Never in production.
 */
export function allowPushTestSeam(allowed: boolean): void {
  if (allowed) testSeam = true;
}

/** The browser's notification permission now, without asking. */
export function notificationPermission(): NotificationPermission | undefined {
  if (typeof window === "undefined") return undefined;
  if (testSeam && window.__recipePushTest?.permission) {
    return window.__recipePushTest.permission;
  }
  return typeof Notification === "undefined"
    ? undefined
    : Notification.permission;
}

/**
 * Hear when the notification permission changes: the browser's own settings
 * can take it away or give it back at any time, and Chrome's question can fade
 * and be answered later. The answer stops it.
 */
export function watchNotificationPermission(hear: () => void): () => void {
  let known = notificationPermission();
  let over = false;
  let status: PermissionStatus | undefined;
  const look = () => {
    const now = notificationPermission();
    if (over || now === known) return;
    known = now;
    hear();
  };
  /* Not every browser says so; coming back to the page looks in all of them. */
  document.addEventListener("visibilitychange", look);
  void navigator.permissions?.query({ name: "notifications" }).then(
    (answer) => {
      if (over) return;
      status = answer;
      status.addEventListener("change", look);
    },
    () => undefined,
  );
  return () => {
    over = true;
    document.removeEventListener("visibilitychange", look);
    status?.removeEventListener("change", look);
  };
}

/** Ask for the permission: only ever from a click. */
function requestNotificationPermission(): Promise<NotificationPermission> {
  if (testSeam && window.__recipePushTest?.permission) {
    return Promise.resolve(window.__recipePushTest.permission);
  }
  return Notification.requestPermission();
}

export type PushSupport = "ok" | "insecure" | "unsupported";

/** Whether this browser, here, can get push notifications at all. */
export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (testSeam && window.__recipePushTest?.registration) return "ok";
  if (!window.isSecureContext) return "insecure";
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  return "ok";
}

/** The worker's registration, or undefined (none yet, or refused). */
export async function pushRegistration(): Promise<
  PushRegistration | undefined
> {
  if (typeof window === "undefined") return undefined;
  if (testSeam && window.__recipePushTest?.registration) {
    return window.__recipePushTest.registration;
  }
  try {
    return (await navigator.serviceWorker?.getRegistration("/")) ?? undefined;
  } catch {
    return undefined;
  }
}

/** This browser's push subscription, or null. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await pushRegistration();
  if (!registration) return null;
  try {
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/** A base64url VAPID key as the bytes `subscribe` takes. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = `${base64url}${"=".repeat((4 - (base64url.length % 4)) % 4)}`
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Whether `subscription` was made with `publicKey`. New VAPID keys on the
 * editor leave a subscription made with the old ones undeliverable, so it is
 * replaced. A browser that doesn't say which key (no `options`) is taken at
 * its word.
 */
export function keyMatches(
  subscription: Pick<PushSubscription, "options">,
  publicKey: string,
): boolean {
  const key = subscription.options?.applicationServerKey;
  if (!key) return true;
  const have = new Uint8Array(key);
  const want = keyBytes(publicKey);
  return have.length === want.length && have.every((b, i) => b === want[i]);
}

async function call<T>(
  method: string,
  path: string,
  body: unknown,
  {
    keepalive = false,
    signal,
  }: { keepalive?: boolean; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    keepalive,
    signal,
  });
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: { message?: string } | string;
  };
  if (!response.ok) {
    const error = data.error;
    throw new Error(
      typeof error === "string"
        ? error
        : (error?.message ?? `The editor answered ${response.status}`),
    );
  }
  return data;
}

export interface SavedDevice {
  device: PushDeviceInfo;
  devices: PushDeviceInfo[];
}

/** Tell the editor this browser's subscription: its switches back. */
export function saveSubscription(
  subscription: PushSubscription,
  kinds?: Partial<PushKinds>,
): Promise<SavedDevice> {
  return call<SavedDevice>("PUT", "/api/push/subscription", {
    subscription: subscription.toJSON(),
    ...(kinds ? { kinds } : {}),
  });
}

/**
 * A subscription made with keys the editor no longer has: the editor
 * forgets it, the browser drops it, and a new one is made with `publicKey`
 * and saved with the old one's switches.
 */
async function replaceSubscription(
  registration: Pick<ServiceWorkerRegistration, "pushManager">,
  old: PushSubscription,
  publicKey: string,
  kinds?: Partial<PushKinds>,
): Promise<{ subscription: PushSubscription; saved: SavedDevice }> {
  await call("DELETE", "/api/push/subscription", {
    endpoint: old.endpoint,
  }).catch(() => undefined);
  await old.unsubscribe().catch(() => false);
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(publicKey),
  });
  const saved = await saveSubscription(subscription, kinds);
  return { subscription, saved };
}

export type RefreshResult =
  | { state: "off" }
  | { state: "removed" }
  | { state: "on"; subscription: PushSubscription; saved: SavedDevice };

/**
 * A visit to Settings › Notifications: this browser's subscription said
 * again — never made again. One the editor no longer has (removed from
 * another device, or this sign-in's devices dropped) is dropped here too
 * and the page shows Off; one made with replaced keys is replaced.
 */
export async function refreshSubscription(
  publicKey: string,
): Promise<RefreshResult> {
  const registration = await pushRegistration();
  if (!registration) return { state: "off" };
  const subscription = await currentSubscription();
  if (!subscription) return { state: "off" };
  const answer = await call<SavedDevice | { removed: true }>(
    "PUT",
    "/api/push/subscription",
    { subscription: subscription.toJSON(), refresh: true },
  );
  if ("removed" in answer) {
    await subscription.unsubscribe().catch(() => false);
    return { state: "removed" };
  }
  if (keyMatches(subscription, publicKey)) {
    return { state: "on", subscription, saved: answer };
  }
  return {
    state: "on",
    ...(await replaceSubscription(
      registration,
      subscription,
      publicKey,
      answer.device.kinds,
    )),
  };
}

export type TurnOnResult =
  | { ok: true; subscription: PushSubscription; saved: SavedDevice }
  | {
      ok: false;
      reason: "denied" | "dismissed" | "unsupported" | "failed";
      message?: string;
    };

/**
 * "Turn on": the browser's permission asked on this click (never on
 * load), a subscription made with the editor's key, and the editor told.
 */
export async function turnOn(publicKey: string): Promise<TurnOnResult> {
  if (pushSupport() !== "ok") return { ok: false, reason: "unsupported" };
  const registration = await pushRegistration();
  if (!registration) return { ok: false, reason: "unsupported" };
  try {
    const permission = await requestNotificationPermission();
    if (permission === "denied") return { ok: false, reason: "denied" };
    if (permission !== "granted") return { ok: false, reason: "dismissed" };
    const existing = await registration.pushManager.getSubscription();
    if (existing && !keyMatches(existing, publicKey)) {
      return {
        ok: true,
        ...(await replaceSubscription(registration, existing, publicKey)),
      };
    }
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      }));
    const saved = await saveSubscription(subscription);
    return { ok: true, subscription, saved };
  } catch (error) {
    return {
      ok: false,
      reason: "failed",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

/** "Turn off": the editor forgets this device, then the browser's subscription goes. */
export async function turnOff({ keepalive = false } = {}): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  try {
    await call(
      "DELETE",
      "/api/push/subscription",
      {
        endpoint: subscription.endpoint,
      },
      { keepalive },
    );
  } finally {
    await subscription.unsubscribe().catch(() => false);
    await closeTimerNotifications(() => true);
  }
}

/**
 * Before signing out (`prepareSignOut`): this device stops getting
 * notifications — the editor forgets it while the session still lets it
 * ask, and the browser's subscription goes. Never throws.
 */
export async function forgetPushDevice(): Promise<void> {
  try {
    await turnOff({ keepalive: true });
  } catch {
    /* Signing out goes on: the next push to it answers 410 and drops it. */
  }
}

/** A switch changed: the device's switches as the editor now has them. */
export function setKinds(
  endpoint: string,
  kinds: Partial<PushKinds>,
): Promise<{ device: PushDeviceInfo }> {
  return call("PATCH", "/api/push/subscription", { endpoint, kinds });
}

/** "Remove" another device of this user's from the list. */
export function removeOtherDevice(
  id: string,
): Promise<{ devices: PushDeviceInfo[] }> {
  return call("DELETE", "/api/push/subscription", { id });
}

/** "Send a test" to this device. */
export async function sendTest(
  endpoint: string,
): Promise<{ sent: boolean; gone?: boolean; error?: string }> {
  const response = await fetch("/api/push/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint }),
    credentials: "same-origin",
  });
  const data = (await response.json().catch(() => ({}))) as {
    sent?: boolean;
    gone?: boolean;
    error?: string | { message?: string };
  };
  return {
    sent: data.sent === true,
    ...(data.gone ? { gone: true } : {}),
    ...(data.error
      ? {
          error:
            typeof data.error === "string"
              ? data.error
              : (data.error.message ?? "Not sent."),
        }
      : {}),
  };
}

/** How long the editor has to take a timer before it counts as out of reach. */
export const TIMER_WAIT_MS = 8_000;

/**
 * A timer started or resumed on this device: rings here `remainingMs` from
 * now (the editor works out the end on its own clock). Rejects when the editor
 * doesn't answer; `scheduled` is false on a device that wants no alerts.
 */
export function scheduleTimerPush(
  endpoint: string,
  timer: {
    timer: string;
    url: string;
    label: string;
    recipe?: string;
    /** Which run of the timer this is: a stop names it. */
    run?: string;
    /** Alert until it is stopped, not once. */
    keepRinging?: boolean;
    remainingMs: number;
  },
): Promise<{ scheduled?: boolean }> {
  return call(
    "POST",
    "/api/push/timer",
    { endpoint, ...timer },
    { keepalive: true, signal: AbortSignal.timeout(TIMER_WAIT_MS) },
  );
}

/** A timer paused, cancelled or cleared. */
export function cancelTimerPush(
  endpoint: string,
  timer: { timer: string; url: string; run?: string },
): Promise<unknown> {
  return call(
    "DELETE",
    "/api/push/timer",
    { endpoint, ...timer },
    { keepalive: true, signal: AbortSignal.timeout(TIMER_WAIT_MS) },
  );
}

/** The most a request that outlives its page may hold, with room to spare. */
const KEEPALIVE_MAX = 60_000;

/** A meal on the clock: this device says when to start each of its steps. */
export function keepDinner(
  endpoint: string,
  meal: DinnerMeal,
): Promise<{ scheduled: boolean }> {
  const body = { endpoint, now: Date.now(), meal };
  return call("PUT", "/api/push/dinner", body, {
    keepalive: JSON.stringify(body).length * 2 < KEEPALIVE_MAX,
    signal: AbortSignal.timeout(TIMER_WAIT_MS),
  });
}

/** Its time was cleared, or its alerts turned off. */
export function forgetDinner(
  endpoint: string,
  about: string,
): Promise<unknown> {
  return call(
    "DELETE",
    "/api/push/dinner",
    { endpoint, about },
    { keepalive: true, signal: AbortSignal.timeout(TIMER_WAIT_MS) },
  );
}

/** A timer as `public/sw-push.js` shows it, without a push. */
export interface NotedTimer {
  timer: string;
  url: string;
  label: string;
  recipe?: string;
  run: string;
  keepRinging: boolean;
  /** The editor doesn't have it: only the open app rings. */
  lost: boolean;
}

/**
 * Whether this browser can show a quiet note with buttons: Chrome and its
 * like. Elsewhere it would sound or couldn't be answered, so there is none.
 */
export function canNoteTimers(): boolean {
  return (
    notificationPermission() === "granted" &&
    ((Notification as unknown as { maxActions?: number }).maxActions ?? 0) >= 2
  );
}

/** Have the worker show timers still counting, or one that is done. */
export async function noteTimers(
  message:
    | {
        type: "timer-counting";
        timers: NotedTimer[];
        /** Only the notes that are there. */
        update?: boolean;
      }
    | { type: "timer-done"; timer: NotedTimer },
): Promise<void> {
  const registration = await pushRegistration();
  registration?.active?.postMessage(message);
}
