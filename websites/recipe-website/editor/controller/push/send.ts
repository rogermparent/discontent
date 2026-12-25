/**
 * 69n: sending a push notification, through the `web-push` package to each
 * device's push service (Google's for Chrome, Mozilla's for Firefox,
 * Apple's for Safari) — so the editor must reach the internet.
 *
 * - A 404 or 410 from the push service means the subscription is gone (the
 *   app was uninstalled, its data cleared, permission taken back): the
 *   device is dropped. So is a 401 or 403 that says the subscription was
 *   made with another key (this editor's VAPID keys were replaced).
 * - Only a browser push service's endpoint is ever sent to
 *   (`endpoint.ts`), over a connection whose DNS refuses a private address;
 *   one that is not is dropped unsent.
 * - A device whose sign-in has ended (signed out elsewhere, expired) gets
 *   nothing until it is signed in and seen again.
 * - Any other failure (no network, the service down) is said once per kind
 *   on stderr until a message of that kind goes through again, and never
 *   thrown: an import or a curator run never fails because a phone could
 *   not be told.
 * - Nothing here logs the private key, the JWT it signs or a device's keys:
 *   a failure is its status code and the push service's host, in the
 *   editor's log only (a page is told in general words).
 */
import { createHash } from "node:crypto";
import { sendNotification, type RequestOptions } from "web-push";
import { pushConfig, pushTestOverride, type PushConfig } from "./config";
import type { PushKind } from "./kinds";
import { allowedPushEndpoint, pushAgent } from "./endpoint";
import type { SeenAlert } from "./seen";
import { removeDevices, sessionHash, type PushDevice } from "./store";

/** What the service worker gets (`public/sw-push.js` reads it). */
export interface PushMessage {
  /**
   * Which switch it answers to; `test` is "Send a test", and `dinner` a step to
   * start, which goes by Timers.
   */
  kind: PushKind | "dinner" | "test";
  title: string;
  body?: string;
  /** Where a tap goes: a path on this editor. */
  url: string;
  /** One notification per tag: a newer one replaces it. */
  tag?: string;
  /** A timer's own id on the page (`step-5-0`): the worker asks the page in front. */
  timer?: string;
  /** Which run of the timer: one stopped on the phone names it. */
  run?: string;
  /** The runs it took over from by "+5 min" on the notification. */
  was?: string[];
  /** The timer's own words and its recipe, for "+5 min" to send back. */
  label?: string;
  recipe?: string;
  /** The worker alerts again between pushes, until it is stopped. */
  keepRinging?: boolean;
  /** A step to start (`dinners.ts`): what its buttons send back. */
  dinner?: {
    about: string;
    key: string;
    steps: string[];
    eat: number;
    what: string;
  };
  /** A photo to show in it: a path on this editor, left out if it can't load. */
  image?: string;
  /** When it was sent, for "seen on another device" (`seen.ts`). */
  at?: number;
  /** Alerts seen since, on any device: the worker closes its own. */
  seen?: SeenAlert[];
}

export interface SendResult {
  sent: number;
  /**
   * Dropped: the push service said the subscription is gone or was made
   * with another key, or its endpoint is not a push service's.
   */
  gone: number;
  failed: number;
  /** The first failure, in words (no secrets). */
  error?: string;
}

/** How long a push service keeps a message for a device that is off, by kind. */
const TTL_SECONDS: Record<PushMessage["kind"], number> = {
  /* A timer alert later than its ten minutes' grace is no use (`timers.ts`). */
  timers: 10 * 60,
  dinner: 10 * 60,
  imports: 24 * 60 * 60,
  curator: 24 * 60 * 60,
  test: 60,
};

/** A send as the test server records it (`/settings/test-push`). */
export interface RecordedPush {
  device: string;
  message: PushMessage;
  at: number;
}

interface SendGlobal {
  __discontentPushWarned?: Set<string>;
  __discontentPushSent?: RecordedPush[];
  /** The test server's answer for a device id: a status code to fail with. */
  __discontentPushFail?: Map<string, number>;
}

function sendGlobal(): SendGlobal {
  return globalThis as SendGlobal;
}

/** What the test server sent, oldest first (TEST_MODE only). */
export function recordedPushes(): RecordedPush[] {
  return [...(sendGlobal().__discontentPushSent ?? [])];
}

/** Forget what the test server sent, and its failures. */
export function clearRecordedPushes(): void {
  sendGlobal().__discontentPushSent = [];
  sendGlobal().__discontentPushFail = new Map();
}

/** Test-only: the next sends to `device` fail with `status`. */
export function failTestPushes(device: string, status: number): void {
  (sendGlobal().__discontentPushFail ??= new Map()).set(device, status);
}

/** An error's status code from the push service, if it has one. */
function statusOf(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown })?.statusCode;
  return typeof status === "number" ? status : undefined;
}

function hostOf(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return "the push service";
  }
}

/** A failure in words: the status and the host, or the network error's code. */
function describe(error: unknown, endpoint: string): string {
  const status = statusOf(error);
  if (status !== undefined) {
    return `${hostOf(endpoint)} answered HTTP ${status}`;
  }
  const code = (error as { code?: unknown })?.code;
  return `${hostOf(endpoint)} could not be reached${
    typeof code === "string" && /^[A-Z_]+$/.test(code) ? ` (${code})` : ""
  }`;
}

/** Said once per kind, until that kind goes through again. */
function warnOnce(kind: string, text: string): void {
  const warned = (sendGlobal().__discontentPushWarned ??= new Set());
  if (warned.has(kind)) return;
  warned.add(kind);
  console.warn(`[push] ${kind} notification not sent: ${text}`);
}

function wentThrough(kind: string): void {
  sendGlobal().__discontentPushWarned?.delete(kind);
}

/** One device, one message: through `web-push`, or the test server's recorder. */
async function deliver(
  device: PushDevice,
  message: PushMessage,
  config: PushConfig,
): Promise<void> {
  if (pushTestOverride()) {
    const status = sendGlobal().__discontentPushFail?.get(device.id);
    if (status !== undefined) {
      throw Object.assign(new Error(`test push failed: ${status}`), {
        statusCode: status,
        body:
          status === 401 || status === 403
            ? "the key in the authorization header does not correspond to the sender ID used to subscribe this user"
            : "",
      });
    }
    (sendGlobal().__discontentPushSent ??= []).push({
      device: device.id,
      message,
      at: Date.now(),
    });
    return;
  }
  const options: RequestOptions = {
    vapidDetails: {
      subject: config.subject,
      publicKey: config.publicKey,
      privateKey: config.privateKey,
    },
    TTL: TTL_SECONDS[message.kind],
    /* A phone that was off gets a ringing timer's last push, not every one. */
    ...(message.keepRinging && message.tag
      ? {
          topic: createHash("sha256")
            .update(message.tag)
            .digest("hex")
            .slice(0, 32),
        }
      : {}),
    urgency:
      message.kind === "timers" || message.kind === "dinner"
        ? "high"
        : "normal",
    timeout: 15_000,
    agent: pushAgent(),
  };
  await sendNotification(
    { endpoint: device.endpoint, keys: device.keys },
    JSON.stringify({ v: 1, ...message }),
    options,
  );
}

/**
 * A 401 or 403 that says the subscription belongs to another key: FCM's
 * "does not correspond to the sender ID", Mozilla's and Apple's mismatch
 * errors. Such a device can never be reached with these keys.
 */
function keyMismatch(error: unknown): boolean {
  const status = statusOf(error);
  if (status !== 401 && status !== 403) return false;
  const body = (error as { body?: unknown })?.body;
  return (
    typeof body === "string" &&
    /does not correspond|mismatch|sender id|VapidPkHash|BadJwtToken/i.test(body)
  );
}

/** The `sessionHash`es of each user's live sign-ins. */
export type LiveSessions = (userId: string) => Promise<ReadonlySet<string>>;

/** The session store's answer (`src/auth.ts`). */
const storedLiveSessions: LiveSessions = async (userId) => {
  const { liveSessionIds } = await import("@/auth");
  return new Set((await liveSessionIds(userId)).map(sessionHash));
};

/** The devices whose sign-in is still live; on a store failure, none. */
async function signedIn(
  devices: readonly PushDevice[],
  liveSessions: LiveSessions,
): Promise<PushDevice[]> {
  const byUser = new Map<string, ReadonlySet<string>>();
  const kept: PushDevice[] = [];
  for (const device of devices) {
    let live = byUser.get(device.userId);
    if (!live) {
      try {
        live = await liveSessions(device.userId);
      } catch (error) {
        warnOnce("sessions", `could not read the sign-ins: ${String(error)}`);
        live = new Set();
      }
      byUser.set(device.userId, live);
    }
    if (live.has(device.session)) kept.push(device);
  }
  return kept;
}

/**
 * Send `message` to `devices`. Never throws: what happened is the answer,
 * gone devices are dropped, and a failure is said once per kind.
 */
export async function sendPush(
  devices: readonly PushDevice[],
  message: PushMessage,
  {
    config = pushConfig(),
    liveSessions = storedLiveSessions,
  }: { config?: PushConfig; liveSessions?: LiveSessions } = {},
): Promise<SendResult> {
  const result: SendResult = { sent: 0, gone: 0, failed: 0 };
  if (!config || devices.length === 0) return result;
  const gone: string[] = [];
  const testHosts = !!pushTestOverride();
  for (const device of await signedIn(devices, liveSessions)) {
    if (!allowedPushEndpoint(device.endpoint, { testHosts })) {
      gone.push(device.id);
      result.gone += 1;
      continue;
    }
    try {
      await deliver(device, message, config);
      result.sent += 1;
    } catch (error) {
      const status = statusOf(error);
      if (status === 404 || status === 410 || keyMismatch(error)) {
        gone.push(device.id);
        result.gone += 1;
        continue;
      }
      result.failed += 1;
      result.error ??= describe(error, device.endpoint);
    }
  }
  if (gone.length > 0) {
    await removeDevices({ ids: gone }).catch((error) => {
      warnOnce("store", `could not drop a gone device: ${String(error)}`);
    });
  }
  if (result.failed > 0 && result.error) warnOnce(message.kind, result.error);
  else if (result.sent > 0) wentThrough(message.kind);
  return result;
}
