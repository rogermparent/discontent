/**
 * 69n: push notifications, off unless this editor has VAPID keys.
 *
 * Three variables, from the editor's environment (on the workstation
 * `~/.config/recipe-deploy/workstation.env`, on the Pi its `.env`, which
 * `pnpm deploy:pi` fills from `uraninite.env`; `pnpm recipes push-keys`
 * makes them):
 *
 * - `RECIPE_PUSH_VAPID_PUBLIC_KEY` — the application server key a browser
 *   subscribes with (public: the Settings page sends it to the browser);
 * - `RECIPE_PUSH_VAPID_PRIVATE_KEY` — signs every message. **Never printed,
 *   logged or sent anywhere**: nothing in this module or `send.ts` puts it in
 *   a message, an error or a response;
 * - `RECIPE_PUSH_SUBJECT` — `mailto:…` or `https://…`, how a push service
 *   reaches the sender (Apple's refuses anything else).
 *
 * Without all three, `pushConfig()` is undefined: no push UI shows, the API
 * answers 404 and nothing is sent. The CLI's `editor/.env` allow-list
 * (`cli/editorEnv.ts`) leaves them out, so only the editor process sends: a
 * CLI or MCP import run in its own process is told by the editor that shares
 * its jobs directory (`terminalImports.ts`).
 *
 * Dependency-free: `controller/jobs/run.ts` asks `pushEnabled()` after
 * every job, before it loads anything of push's.
 */

export const PUSH_ENV = {
  publicKey: "RECIPE_PUSH_VAPID_PUBLIC_KEY",
  privateKey: "RECIPE_PUSH_VAPID_PRIVATE_KEY",
  subject: "RECIPE_PUSH_SUBJECT",
} as const;

export interface PushConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** What a test server runs with instead of the environment (`setPushTestOverride`). */
export interface PushTestOverride {
  config: PushConfig;
}

interface PushConfigGlobal {
  __discontentPushTest?: PushTestOverride;
  __discontentPushConfigWarned?: boolean;
}

/** A VAPID key as base64url: the public key 65 bytes (87 chars), the private 32 (43). */
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
}

/** A subject a push service takes: `mailto:` an address, or an https URL. */
export function validSubject(subject: string): boolean {
  /* `URL` drops a newline silently: one line, checked before it parses. */
  if (/[\r\n]/.test(subject)) return false;
  if (/^mailto:[^\s@]+@[^\s@]+$/.test(subject)) return true;
  try {
    return new URL(subject).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * This editor's push setup, or undefined (off). A set but malformed one is
 * off too, said once on stderr — naming the variable, never its value.
 */
export function pushConfig(
  env: NodeJS.ProcessEnv = process.env,
): PushConfig | undefined {
  const global = globalThis as PushConfigGlobal;
  if (env.TEST_MODE && global.__discontentPushTest) {
    return global.__discontentPushTest.config;
  }
  const publicKey = envValue(env, PUSH_ENV.publicKey);
  const privateKey = envValue(env, PUSH_ENV.privateKey);
  const subject = envValue(env, PUSH_ENV.subject);
  if (!publicKey && !privateKey && !subject) return undefined;
  const problem = !publicKey
    ? `${PUSH_ENV.publicKey} is not set`
    : !privateKey
      ? `${PUSH_ENV.privateKey} is not set`
      : !subject
        ? `${PUSH_ENV.subject} is not set`
        : !BASE64URL.test(publicKey) || publicKey.length !== 87
          ? `${PUSH_ENV.publicKey} is not a VAPID public key (87 base64url characters)`
          : !BASE64URL.test(privateKey) || privateKey.length !== 43
            ? `${PUSH_ENV.privateKey} is not a VAPID private key (43 base64url characters)`
            : !validSubject(subject)
              ? `${PUSH_ENV.subject} must be mailto:<address> or an https:// URL`
              : undefined;
  if (problem) {
    if (!global.__discontentPushConfigWarned) {
      global.__discontentPushConfigWarned = true;
      console.warn(`[push] off: ${problem}`);
    }
    return undefined;
  }
  return { publicKey: publicKey!, privateKey: privateKey!, subject: subject! };
}

/** Whether this editor sends push notifications at all. */
export function pushEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return pushConfig(env) !== undefined;
}

/**
 * Test-only: `/settings/test-push?on=1` runs this server process with
 * made-up keys and the recording sender (`send.ts`), read under
 * `TEST_MODE` only; `undefined` puts it back.
 */
export function setPushTestOverride(
  override: PushTestOverride | undefined,
): void {
  (globalThis as PushConfigGlobal).__discontentPushTest = override;
}

/** The override above, under `TEST_MODE` only. */
export function pushTestOverride(
  env: NodeJS.ProcessEnv = process.env,
): PushTestOverride | undefined {
  return env.TEST_MODE
    ? (globalThis as PushConfigGlobal).__discontentPushTest
    : undefined;
}
