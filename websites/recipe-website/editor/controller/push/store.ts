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
 * Writes run one at a time in this process (one promise chain); only the
 * editor process writes here (`config.ts`: the CLI has no keys).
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
import { getSettingsDirectory } from "@discontent/cms/settings";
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
  try {
    if (new URL(endpoint).protocol !== "https:") return undefined;
  } catch {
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
      if (!subscription || typeof raw.user !== "string") return [];
      return [
        {
          ...subscription,
          id: deviceId(subscription.endpoint),
          user: raw.user,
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
    async () => {
      const { devices, result } = change(await readDevices(dir));
      if (devices) {
        await writePrivateJson(devicesPath(dir), {
          v: 1,
          devices,
        } satisfies StoreFile);
      }
      return result;
    },
  );
  global.__discontentPushStoreQueue = run.catch(() => undefined);
  return run;
}

/**
 * Turn a device on for `user`, or say it again: the same endpoint keeps its
 * switches (a reload re-registers), unless it was another user's — then it
 * is this user's now, with every kind on.
 */
export function saveDevice(
  {
    user,
    subscription,
    label,
    kinds,
  }: {
    user: string;
    subscription: PushSubscriptionJson;
    label: string;
    kinds?: Partial<PushKinds>;
  },
  { dir = pushDirectory(), now = Date.now() } = {},
): Promise<PushDevice> {
  const id = deviceId(subscription.endpoint);
  return changeDevices(dir, (devices) => {
    const existing = devices.find((device) => device.id === id);
    const kept = existing && existing.user === user ? existing : undefined;
    const device: PushDevice = {
      ...subscription,
      id,
      user,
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
 * Drop devices: by id (`user` set: only that user's), or every device of
 * `user` (no ids). Answers how many went.
 */
export function removeDevices(
  { user, ids }: { user?: string; ids?: readonly string[] },
  { dir = pushDirectory() } = {},
): Promise<number> {
  return changeDevices(dir, (devices) => {
    const kept = devices.filter((device) => {
      if (user !== undefined && device.user !== user) return true;
      if (ids !== undefined && !ids.includes(device.id)) return true;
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
