/**
 * 69n: sending a push notification, through the `web-push` package to each
 * device's push service (Google's for Chrome, Mozilla's for Firefox,
 * Apple's for Safari) — so the editor must reach the internet.
 *
 * - A 404 or 410 from the push service means the subscription is gone (the
 *   app was uninstalled, its data cleared, permission taken back): the
 *   device is dropped.
 * - Any other failure (no network, the service down) is said once per kind
 *   on stderr until a message of that kind goes through again, and never
 *   thrown: an import or a curator run never fails because a phone could
 *   not be told.
 * - Nothing here logs the private key, the JWT it signs or a device's keys:
 *   a failure is its status code and the push service's host.
 */
import { sendNotification, type RequestOptions } from "web-push";
import { pushConfig, pushTestOverride, type PushConfig } from "./config";
import type { PushKind } from "./kinds";
import { removeDevices, type PushDevice } from "./store";

/** What the service worker gets (`public/sw-push.js` reads it). */
export interface PushMessage {
  /** Which switch it answers to; `test` is "Send a test". */
  kind: PushKind | "test";
  title: string;
  body?: string;
  /** Where a tap goes: a path on this editor. */
  url: string;
  /** One notification per tag: a newer one replaces it. */
  tag?: string;
  /** A timer's own id on the page (`step-5-0`): the worker asks the page in front. */
  timer?: string;
}

export interface SendResult {
  sent: number;
  /** Dropped: the push service said the subscription is gone. */
  gone: number;
  failed: number;
  /** The first failure, in words (no secrets). */
  error?: string;
}

/** How long a push service keeps a message for a device that is off, by kind. */
const TTL_SECONDS: Record<PushMessage["kind"], number> = {
  /* A timer alert later than its ten minutes' grace is no use (`timers.ts`). */
  timers: 10 * 60,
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
    urgency: message.kind === "timers" ? "high" : "normal",
    timeout: 15_000,
  };
  await sendNotification(
    { endpoint: device.endpoint, keys: device.keys },
    JSON.stringify({ v: 1, ...message }),
    options,
  );
}

/**
 * Send `message` to `devices`. Never throws: what happened is the answer,
 * gone devices are dropped, and a failure is said once per kind.
 */
export async function sendPush(
  devices: readonly PushDevice[],
  message: PushMessage,
  { config = pushConfig() }: { config?: PushConfig } = {},
): Promise<SendResult> {
  const result: SendResult = { sent: 0, gone: 0, failed: 0 };
  if (!config || devices.length === 0) return result;
  const gone: string[] = [];
  for (const device of devices) {
    try {
      await deliver(device, message, config);
      result.sent += 1;
    } catch (error) {
      const status = statusOf(error);
      if (status === 404 || status === 410) {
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
