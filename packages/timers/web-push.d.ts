/**
 * `web-push` 4 ships no types (and `@types/web-push` describes 3.x), so
 * these cover only what is called here: `sendNotification` with the
 * options it is passed, and `generateVAPIDKeys` (the recipe editor's
 * `push-keys` too, and its test server's `/settings/test-push`). 4.0 is
 * ESM with named exports only — there is no default export to import.
 *
 * A failed send rejects with a `WebPushError` carrying `statusCode` and
 * `body`; `send.ts` reads those as unknowns, so the class is left out.
 */
declare module "web-push" {
  import type { Agent } from "node:https";

  export interface PushSubscription {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }

  export interface VapidDetails {
    /** A `mailto:` or `https:` URL. */
    subject: string;
    publicKey: string;
    privateKey: string;
  }

  export type Urgency = "very-low" | "low" | "normal" | "high";

  export interface RequestOptions {
    vapidDetails?: VapidDetails;
    /** Seconds the push service keeps it for a device that is off. */
    TTL?: number;
    urgency?: Urgency;
    /** Of those with one topic, a device that is off gets the last. */
    topic?: string;
    /** Milliseconds; the socket is destroyed after. */
    timeout?: number;
    /** Must be an `https.Agent` (web-push checks `instanceof`). */
    agent?: Agent;
  }

  export interface SendResult {
    statusCode: number;
    body: string;
    headers: Record<string, string | string[] | undefined>;
  }

  export function sendNotification(
    subscription: PushSubscription,
    payload?: string | Buffer | null,
    options?: RequestOptions,
  ): Promise<SendResult>;

  export function generateVAPIDKeys(): {
    publicKey: string;
    privateKey: string;
  };
}
