/**
 * 69n: the devices that get push notifications, one record per browser
 * subscription, in this editor's settings directory
 * (`<settings>/push/devices.json`, mode 600) — never the content
 * repository: a subscription belongs to one editor (the workstation and the
 * Pi are two origins, so a phone subscribes to each on its own), and its
 * endpoint is a capability URL.
 *
 * A device is keyed by a hash of its endpoint and belongs to the signed-in
 * user who turned it on. It is dropped when the push service answers 404 or
 * 410 (`send.ts`), when it is turned off or signed out from that device
 * (the page's `prepareSignOut`), and with every device of its user on "Sign
 * out everywhere".
 *
 * A device also records which sign-in turned it on (a hash of the session
 * id, and the user's id): signing out drops that session's devices on the
 * server (`signOutAction`), and a device whose session has ended gets
 * nothing (`send.ts`) until it is signed in and seen again.
 *
 * Every read-modify-write runs under a lock file beside the data (the cms
 * `fileLock`, as the Claude ledger does), one at a time in this process too.
 * An endpoint must be a browser push service's (`endpoint.ts`); a stored one
 * that is not is dropped when read.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  acquireLock,
  processIdentity,
  releaseLock,
  type LockRecord,
} from "@discontent/cms/git/fileLock";
import { getSettingsDirectory } from "@discontent/cms/settings";
import { ulid } from "@discontent/cms/util/ulid";
import { pushTestOverride } from "./config";
import { allowedPushEndpoint } from "./endpoint";
import {
  DEFAULT_PUSH_KINDS,
  PUSH_KINDS,
  type PushKind,
  type PushKinds,
} from "./kinds";

export interface PushSubscriptionJson {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface PushDevice extends PushSubscriptionJson {
  /** 16 hex characters of the endpoint's SHA-256. */
  id: string;
  /** The signed-in user's email when it was turned on. */
  user: string;
  /** That user's id (the session store's key). */
  userId: string;
  /** `sessionHash` of the sign-in that turned it on or last saw it. */
  session: string;
  kinds: PushKinds;
  /** "Chrome on Android", from the browser's user agent. */
  label: string;
  createdAt: number;
}

/** What a page may see of a device: never its endpoint or keys. */
export interface PushDeviceView {
  id: string;
  label: string;
  kinds: PushKinds;
  createdAt: number;
}

/** More than this per user, and the oldest goes. */
export const DEVICES_PER_USER_MAX = 20;

interface StoreFile {
  v: 1;
  devices: PushDevice[];
}

interface StoreGlobal {
  __discontentPushStoreQueue?: Promise<unknown>;
}

export function pushDirectory(): string {
  return path.join(getSettingsDirectory(), "push");
}

function devicesPath(dir: string): string {
  return path.join(dir, "devices.json");
}

/** A session id as a device keeps it: 16 hex of its SHA-256, never the id. */
export function sessionHash(sessionId: string): string {
  return createHash("sha256")
    .update(`push-session:${sessionId}`)
    .digest("hex")
    .slice(0, 16);
}

const LOCK_ID = "pushLockId";
/** A write takes milliseconds; past this the holder crashed. */
const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 10_000;

/**
 * Run `fn` holding `<dir>/<name>.lock` — every process, one at a time
 * (the cms `fileLock`).
 */
export async function withPushLock<T>(
  dir: string,
  name: string,
  fn: () => Promise<T>,
): Promise<T> {
  await mkdir(/*turbopackIgnore: true*/ dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `${name}.lock`);
  const id = ulid();
  const record: LockRecord & Record<string, unknown> = {
    ...processIdentity(),
    [LOCK_ID]: id,
    op: `push ${name}`,
  };
  await acquireLock(file, record, {
    idKey: LOCK_ID,
    deadline: Date.now() + LOCK_WAIT_MS,
    staleMs: LOCK_STALE_MS,
  });
  try {
    return await fn();
  } finally {
    await releaseLock(file, LOCK_ID, id).catch(() => undefined);
  }
}

export function deviceId(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 16);
}

export function deviceView(device: PushDevice): PushDeviceView {
  return {
    id: device.id,
    label: device.label,
    kinds: { ...device.kinds },
    createdAt: device.createdAt,
  };
}

/** A JSON file, written whole, readable by this user only. */
export async function writePrivateJson(
  file: string,
  data: unknown,
): Promise<void> {
  await mkdir(/*turbopackIgnore: true*/ path.dirname(file), {
    recursive: true,
    mode: 0o700,
  });
  const temporary = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(
      /*turbopackIgnore: true*/ temporary,
      `${JSON.stringify(data, null, 2)}\n`,
      { mode: 0o600 },
    );
    await rename(/*turbopackIgnore: true*/ temporary, file);
    await chmod(/*turbopackIgnore: true*/ file, 0o600).catch(() => undefined);
  } catch (error) {
    await rm(/*turbopackIgnore: true*/ temporary, { force: true });
    throw error;
  }
}

/** A subscription as the browser's `toJSON()` gives it, checked. */
export function parseSubscription(
  value: unknown,
): PushSubscriptionJson | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { endpoint, keys } = value as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (typeof endpoint !== "string" || endpoint.length > 2048) return undefined;
  if (!allowedPushEndpoint(endpoint, { testHosts: !!pushTestOverride() })) {
    return undefined;
  }
  const p256dh = keys?.p256dh;
  const auth = keys?.auth;
  if (
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    !/^[A-Za-z0-9_=-]{16,200}$/.test(p256dh) ||
    !/^[A-Za-z0-9_=-]{8,100}$/.test(auth)
  ) {
    return undefined;
  }
  return { endpoint, keys: { p256dh, auth } };
}

function cleanKinds(value: unknown): PushKinds {
  const kinds = { ...DEFAULT_PUSH_KINDS };
  if (value && typeof value === "object") {
    for (const kind of PUSH_KINDS) {
      const on = (value as Record<string, unknown>)[kind];
      if (typeof on === "boolean") kinds[kind] = on;
    }
  }
  return kinds;
}

/** Every device, as stored; a missing or unreadable file is none. */
export async function readDevices(
  dir: string = pushDirectory(),
): Promise<PushDevice[]> {
  let text: string;
  try {
    text = await readFile(/*turbopackIgnore: true*/ devicesPath(dir), "utf8");
  } catch {
    return [];
  }
  try {
    const parsed = JSON.parse(text) as Partial<StoreFile>;
    if (!Array.isArray(parsed.devices)) return [];
    return parsed.devices.flatMap((raw): PushDevice[] => {
      const subscription = parseSubscription(raw);
      if (
        !subscription ||
        typeof raw.user !== "string" ||
        typeof raw.userId !== "string" ||
        typeof raw.session !== "string"
      ) {
        return [];
      }
      return [
        {
          ...subscription,
          id: deviceId(subscription.endpoint),
          user: raw.user,
          userId: raw.userId,
          session: raw.session,
          kinds: cleanKinds(raw.kinds),
          label: typeof raw.label === "string" ? raw.label : "A browser",
          createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
        },
      ];
    });
  } catch {
    console.warn(`[push] ${devicesPath(dir)} is not readable JSON`);
    return [];
  }
}

/** Run `change` over the devices, one write at a time; answers its result. */
async function changeDevices<T>(
  dir: string,
  change: (devices: PushDevice[]) => { devices?: PushDevice[]; result: T },
): Promise<T> {
  const global = globalThis as StoreGlobal;
  const run = (global.__discontentPushStoreQueue ?? Promise.resolve()).then(
    () =>
      withPushLock(dir, "devices", async () => {
        const { devices, result } = change(await readDevices(dir));
        if (devices) {
          await writePrivateJson(devicesPath(dir), {
            v: 1,
            devices,
          } satisfies StoreFile);
        }
        return result;
      }),
  );
  global.__discontentPushStoreQueue = run.catch(() => undefined);
  return run;
}

/** Who is saving a device: the signed-in user and their session. */
export interface PushOwner {
  user: string;
  userId: string;
  /** `sessionHash(session.id)`. */
  session: string;
}

/**
 * Turn a device on for `owner`, or say it again: the same endpoint keeps its
 * switches (a reload re-registers), unless it was another user's — then it
 * is this user's now, with every kind on. `refresh`: only say it again —
 * a device this user doesn't have (removed from another device, signed
 * out) answers `undefined` and is not made again.
 */
export function saveDevice(
  {
    owner,
    subscription,
    label,
    kinds,
    refresh = false,
  }: {
    owner: PushOwner;
    subscription: PushSubscriptionJson;
    label: string;
    kinds?: Partial<PushKinds>;
    refresh?: boolean;
  },
  { dir = pushDirectory(), now = Date.now() } = {},
): Promise<PushDevice | undefined> {
  const id = deviceId(subscription.endpoint);
  const { user } = owner;
  return changeDevices(dir, (devices) => {
    const existing = devices.find((device) => device.id === id);
    const kept = existing && existing.user === user ? existing : undefined;
    if (refresh && !kept) return { result: undefined };
    const device: PushDevice = {
      ...subscription,
      id,
      user,
      userId: owner.userId,
      session: owner.session,
      label,
      kinds: { ...(kept?.kinds ?? DEFAULT_PUSH_KINDS), ...kinds },
      createdAt: kept?.createdAt ?? now,
    };
    const others = devices.filter((other) => other.id !== id);
    const mine = others.filter((other) => other.user === user);
    const dropped = new Set(
      mine
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(0, Math.max(0, mine.length + 1 - DEVICES_PER_USER_MAX))
        .map((other) => other.id),
    );
    return {
      devices: [...others.filter((other) => !dropped.has(other.id)), device],
      result: device,
    };
  });
}

/** Change one device's switches; undefined when it is not `user`'s. */
export function updateDeviceKinds(
  user: string,
  id: string,
  kinds: Partial<PushKinds>,
  { dir = pushDirectory() } = {},
): Promise<PushDevice | undefined> {
  return changeDevices(dir, (devices) => {
    const device = devices.find(
      (candidate) => candidate.id === id && candidate.user === user,
    );
    if (!device) return { result: undefined };
    const updated = { ...device, kinds: { ...device.kinds, ...kinds } };
    return {
      devices: devices.map((candidate) =>
        candidate.id === id ? updated : candidate,
      ),
      result: updated,
    };
  });
}

/**
 * Drop devices: by id, by the sign-in that turned them on (`sessions`:
 * `sessionHash`es), or every device of `user` — each filter narrowing
 * (`user` with `ids`: only that user's). Answers how many went.
 */
export function removeDevices(
  {
    user,
    ids,
    sessions,
  }: {
    user?: string;
    ids?: readonly string[];
    sessions?: readonly string[];
  },
  { dir = pushDirectory() } = {},
): Promise<number> {
  return changeDevices(dir, (devices) => {
    const kept = devices.filter((device) => {
      if (user !== undefined && device.user !== user) return true;
      if (ids !== undefined && !ids.includes(device.id)) return true;
      if (sessions !== undefined && !sessions.includes(device.session)) {
        return true;
      }
      return false;
    });
    const removed = devices.length - kept.length;
    return removed > 0 ? { devices: kept, result: removed } : { result: 0 };
  });
}

/** The devices a kind of message goes to (`user` set: only theirs). */
export async function devicesFor(
  kind: PushKind,
  { user, dir = pushDirectory() }: { user?: string; dir?: string } = {},
): Promise<PushDevice[]> {
  return (await readDevices(dir)).filter(
    (device) =>
      device.kinds[kind] && (user === undefined || device.user === user),
  );
}

/** One of `user`'s devices by its endpoint, or undefined. */
export async function deviceByEndpoint(
  user: string,
  endpoint: string,
  { dir = pushDirectory() } = {},
): Promise<PushDevice | undefined> {
  const id = deviceId(endpoint);
  return (await readDevices(dir)).find(
    (device) => device.id === id && device.user === user,
  );
}
