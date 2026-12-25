// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * 69n: push notifications on the server — the config (off without keys),
 * the device store, the sender with `web-push` mocked (no push service is
 * ever reached), the kitchen timers' clock (schedule, restart, cancel, the
 * ten minutes' grace), the per-kind switches and the job alerts.
 */
const webPush = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  generateVAPIDKeys: vi.fn(),
}));
vi.mock("web-push", () => webPush);

import {
  PUSH_ENV,
  pushConfig,
  pushEnabled,
  validSubject,
} from "../websites/recipe-website/editor/controller/push/config";
import {
  deviceId,
  devicesFor,
  readDevices,
  parseSubscription,
  removeDevices,
  saveDevice,
  sessionHash,
  updateDeviceKinds,
  type PushDevice,
} from "../websites/recipe-website/editor/controller/push/store";
import { sendPush } from "../websites/recipe-website/editor/controller/push/send";
import {
  LATE_MS,
  RING_EVERY_MS,
  TimerClock,
  parseExtendRequest,
  parseTimerRequest,
  timerMessage,
} from "../websites/recipe-website/editor/controller/push/timers";
import {
  alertJobEnded,
  importAlert,
} from "../websites/recipe-website/editor/controller/push/alerts";
import {
  SEEN_MAX,
  markSeen,
  parseSeen,
  seenAlerts,
} from "../websites/recipe-website/editor/controller/push/seen";
import {
  allowedPushEndpoint,
  guardedLookup,
  pushAgent,
} from "../websites/recipe-website/editor/controller/push/endpoint";
import { redactUrlText } from "../websites/recipe-website/editor/controller/jobs/log";
import { liveSessionIds } from "./stub_auth.js";
import type { JobMeta } from "../websites/recipe-website/editor/controller/jobs/store";

/* Keys of the right shape (87 and 43 base64url characters): never used to sign. */
const PUBLIC = `B${"x".repeat(86)}`;
const PRIVATE = "p".repeat(43);
const KEYS = {
  [PUSH_ENV.publicKey]: PUBLIC,
  [PUSH_ENV.privateKey]: PRIVATE,
  [PUSH_ENV.subject]: "mailto:cook@example.com",
};

const subscription = (n: number) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/device-${n}`,
  keys: {
    p256dh: `BKey${"a".repeat(80)}${n}`,
    auth: `auth${"b".repeat(18)}${n}`,
  },
});

let settings: string;
const savedEnv: Record<string, string | undefined> = {};

function setEnv(values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    if (!(name in savedEnv)) savedEnv[name] = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

beforeEach(() => {
  settings = mkdtempSync(path.join(tmpdir(), "push-settings-"));
  setEnv({
    SETTINGS_DIRECTORY: settings,
    [PUSH_ENV.publicKey]: undefined,
    [PUSH_ENV.privateKey]: undefined,
    [PUSH_ENV.subject]: undefined,
  });
  liveSessionIds.mockReset();
  liveSessionIds.mockImplementation(
    async (userId: string) => SIGN_INS[userId] ?? [],
  );
  webPush.sendNotification.mockReset();
  webPush.sendNotification.mockResolvedValue({ statusCode: 201 });
  (
    globalThis as { __discontentPushWarned?: Set<string> }
  ).__discontentPushWarned = undefined;
});

afterEach(() => {
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    delete savedEnv[name];
  }
  rmSync(settings, { recursive: true, force: true });
  vi.restoreAllMocks();
});

/* Each user's live sign-in (`liveSessionIds`, the `@/auth` stub). */
const SIGN_INS: Record<string, string[]> = {
  "id-cook@example.com": ["session-cook"],
  "id-other@example.com": ["session-other"],
};

async function device(
  n: number,
  kinds?: Partial<PushDevice["kinds"]>,
  user = "cook@example.com",
  session = `session-${user.split("@")[0]}`,
): Promise<PushDevice> {
  const saved = await saveDevice({
    owner: { user, userId: `id-${user}`, session: sessionHash(session) },
    subscription: subscription(n),
    label: `Phone ${n}`,
    kinds,
  });
  if (!saved) throw new Error("not saved");
  return saved;
}

describe("the config: off unless all three are set", () => {
  it("is off with no keys, and nothing is sent", async () => {
    expect(pushConfig()).toBeUndefined();
    expect(pushEnabled()).toBe(false);
    const phone = await device(1);
    const result = await sendPush([phone], {
      kind: "test",
      title: "t",
      url: "/",
    });
    expect(result).toEqual({ sent: 0, gone: 0, failed: 0 });
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });

  it("is on with all three", () => {
    setEnv(KEYS);
    expect(pushConfig()).toEqual({
      publicKey: PUBLIC,
      privateKey: PRIVATE,
      subject: "mailto:cook@example.com",
    });
  });

  it("is off when one is missing or malformed, said once without the value", () => {
    (
      globalThis as { __discontentPushConfigWarned?: boolean }
    ).__discontentPushConfigWarned = undefined;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setEnv({ ...KEYS, [PUSH_ENV.privateKey]: "short" });
    expect(pushConfig()).toBeUndefined();
    expect(pushConfig()).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(PUSH_ENV.privateKey);
    expect(String(warn.mock.calls[0][0])).not.toContain("short");
    setEnv({ ...KEYS, [PUSH_ENV.subject]: undefined });
    expect(pushEnabled()).toBe(false);
  });

  it("takes mailto: and https: subjects only", () => {
    expect(validSubject("mailto:cook@example.com")).toBe(true);
    expect(validSubject("https://recipes.example")).toBe(true);
    expect(validSubject("http://recipes.example")).toBe(false);
    expect(validSubject("cook@example.com")).toBe(false);
  });
});

describe("push endpoints: the browsers' push services only", () => {
  it("takes FCM, Mozilla, Windows and Apple on https's default port", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://eu-west.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-by3p.notify.windows.com/w/?token=abc",
      "https://web.push.apple.com/QGx",
      "https://api.push.apple.com/3/device/abc",
      "https://fcm.googleapis.com:443/fcm/send/abc",
    ]) {
      expect(allowedPushEndpoint(endpoint), endpoint).toBe(true);
    }
  });

  it("refuses this machine, the LAN, http, another port, credentials and lookalikes", () => {
    for (const endpoint of [
      "https://127.0.0.1/send",
      "https://127.0.0.1:3000/send",
      "https://[::1]/send",
      "https://192.168.1.1/send",
      "https://10.0.0.5/send",
      "https://172.16.4.2/send",
      "https://localhost/send",
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com:8443/fcm/send/abc",
      "https://user:pw@fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com.evil.example/fcm/send/abc",
      "https://evilfcm.googleapis.com/fcm/send/abc",
      "https://notify.windows.com.evil.example/x",
      "https://push.apple.com/x",
      "https://push.test.invalid/send/x",
      "not a url",
    ]) {
      expect(allowedPushEndpoint(endpoint), endpoint).toBe(false);
    }
    expect(
      allowedPushEndpoint("https://push.test.invalid/send/x", {
        testHosts: true,
      }),
    ).toBe(true);
  });

  it("is checked when a subscription is saved and when the store is read", async () => {
    expect(
      parseSubscription({
        ...subscription(1),
        endpoint: "https://192.168.1.1/send/x",
      }),
    ).toBeUndefined();
    expect(
      parseSubscription({
        ...subscription(1),
        endpoint: "https://localhost/x",
      }),
    ).toBeUndefined();
    const kept = await device(1);
    const file = path.join(settings, "push", "devices.json");
    const stored = JSON.parse(readFileSync(file, "utf8")) as {
      devices: Record<string, unknown>[];
    };
    stored.devices.push({
      ...stored.devices[0],
      endpoint: "https://127.0.0.1:9000/scan",
    });
    writeFileSync(file, JSON.stringify(stored));
    expect((await readDevices()).map((d) => d.id)).toEqual([kept.id]);
  });

  it("refuses a name that resolves to a private address at connection time", async () => {
    const answer = await new Promise<{ code?: string }>((resolve) => {
      guardedLookup("localhost", { all: true }, (error) =>
        resolve({ code: (error as NodeJS.ErrnoException | null)?.code }),
      );
    });
    expect(answer.code).toBe("EPUSHREFUSED");
  });
});

describe("the device store", () => {
  it("keeps one record per endpoint, its switches across a re-save", async () => {
    const first = await device(1);
    expect(first.id).toBe(deviceId(subscription(1).endpoint));
    expect(first.kinds).toEqual({ timers: true, imports: true, curator: true });
    await updateDeviceKinds("cook@example.com", first.id, { imports: false });
    const again = await device(1);
    expect(again.kinds.imports).toBe(false);
    expect(await readDevices()).toHaveLength(1);
    const file = path.join(settings, "push", "devices.json");
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("gives a device another user signed in on to that user, every kind on", async () => {
    const first = await device(1, { curator: false });
    const taken = await device(1, undefined, "other@example.com");
    expect(taken.id).toBe(first.id);
    expect(taken.user).toBe("other@example.com");
    expect(taken.kinds.curator).toBe(true);
    expect(
      await updateDeviceKinds("cook@example.com", first.id, { timers: false }),
    ).toBeUndefined();
  });

  it("refresh says a device again but never makes one", async () => {
    const owner = {
      user: "cook@example.com",
      userId: "id-cook@example.com",
      session: sessionHash("session-cook"),
    };
    expect(
      await saveDevice({
        owner,
        subscription: subscription(1),
        label: "Phone",
        refresh: true,
      }),
    ).toBeUndefined();
    expect(await readDevices()).toEqual([]);
    await device(1, { imports: false });
    const again = await saveDevice({
      owner: { ...owner, session: sessionHash("a-new-sign-in") },
      subscription: subscription(1),
      label: "Phone",
      refresh: true,
    });
    expect(again?.kinds.imports).toBe(false);
    expect(again?.session).toBe(sessionHash("a-new-sign-in"));
  });

  it("drops a sign-in's devices (sign out on the server)", async () => {
    await device(1, undefined, "cook@example.com", "session-a");
    const other = await device(2, undefined, "cook@example.com", "session-b");
    expect(await removeDevices({ sessions: [sessionHash("session-a")] })).toBe(
      1,
    );
    expect((await readDevices()).map((d) => d.id)).toEqual([other.id]);
  });

  it("writes under a lock file beside the data", async () => {
    await Promise.all([1, 2, 3, 4, 5].map((n) => device(n)));
    expect(await readDevices()).toHaveLength(5);
    expect(existsSync(path.join(settings, "push", "devices.lock"))).toBe(false);
  });

  it("drops by id, and every device of a user (sign out everywhere)", async () => {
    const one = await device(1);
    await device(2);
    await device(3, undefined, "other@example.com");
    expect(
      await removeDevices({ user: "other@example.com", ids: [one.id] }),
    ).toBe(0);
    expect(
      await removeDevices({ user: "cook@example.com", ids: [one.id] }),
    ).toBe(1);
    expect(await removeDevices({ user: "cook@example.com" })).toBe(1);
    expect((await readDevices()).map((d) => d.user)).toEqual([
      "other@example.com",
    ]);
  });

  it("answers the devices a kind goes to", async () => {
    await device(1, { imports: false });
    const two = await device(2);
    expect((await devicesFor("imports")).map((d) => d.id)).toEqual([two.id]);
    expect(await devicesFor("timers")).toHaveLength(2);
  });
});

describe("sending (web-push mocked)", () => {
  beforeEach(() => setEnv(KEYS));

  it("sends the message as JSON with the VAPID details", async () => {
    const phone = await device(1);
    const result = await sendPush([phone], {
      kind: "imports",
      title: "Imported Onion Soup",
      url: "/recipe/onion-soup",
      tag: "import:1",
    });
    expect(result).toEqual({ sent: 1, gone: 0, failed: 0 });
    const [sub, payload, options] = webPush.sendNotification.mock.calls[0];
    expect(sub).toEqual(subscription(1));
    expect(JSON.parse(payload)).toEqual({
      v: 1,
      kind: "imports",
      title: "Imported Onion Soup",
      url: "/recipe/onion-soup",
      tag: "import:1",
    });
    expect(options.vapidDetails).toEqual({
      subject: "mailto:cook@example.com",
      publicKey: PUBLIC,
      privateKey: PRIVATE,
    });
    expect(options.TTL).toBe(24 * 60 * 60);
  });

  it("sends nothing to a device whose sign-in has ended", async () => {
    await device(1, undefined, "cook@example.com", "signed-out-session");
    const live = await device(2);
    const result = await sendPush(await readDevices(), {
      kind: "imports",
      title: "x",
      url: "/",
    });
    expect(result.sent).toBe(1);
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    expect(webPush.sendNotification.mock.calls[0][0].endpoint).toBe(
      live.endpoint,
    );
    /* Kept: signed in again on it, it is seen again (`refresh`). */
    expect(await readDevices()).toHaveLength(2);
  });

  it("drops a device made with replaced keys (401/403 naming the mismatch)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fcm = await device(1);
    const other = await device(2);
    webPush.sendNotification.mockImplementation(
      async (sub: { endpoint: string }) => {
        if (sub.endpoint.endsWith("-1")) {
          throw Object.assign(new Error("403"), {
            statusCode: 403,
            body: "the key in the authorization header does not correspond to the sender ID used to subscribe this user.",
          });
        }
        throw Object.assign(new Error("401"), {
          statusCode: 401,
          body: "Unauthorized: missing authorization header",
        });
      },
    );
    const result = await sendPush([fcm, other], {
      kind: "imports",
      title: "x",
      url: "/",
    });
    expect(result).toMatchObject({ sent: 0, gone: 1, failed: 1 });
    expect((await readDevices()).map((d) => d.id)).toEqual([other.id]);
  });

  it("drops a stored device whose endpoint is not a push service's, unsent", async () => {
    const phone = await device(1);
    const rogue = { ...phone, endpoint: "https://192.168.1.1/x" };
    const result = await sendPush([rogue], {
      kind: "imports",
      title: "x",
      url: "/",
    });
    expect(result.gone).toBe(1);
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });

  it("connects through the guarded agent", async () => {
    const phone = await device(1);
    await sendPush([phone], { kind: "test", title: "t", url: "/" });
    expect(webPush.sendNotification.mock.calls[0][2].agent).toBe(pushAgent());
  });

  it("drops a device the push service says is gone (404, 410)", async () => {
    const one = await device(1);
    const two = await device(2);
    const three = await device(3);
    webPush.sendNotification.mockImplementation(
      async (sub: { endpoint: string }) => {
        if (sub.endpoint.endsWith("-1"))
          throw Object.assign(new Error("gone"), { statusCode: 410 });
        if (sub.endpoint.endsWith("-2"))
          throw Object.assign(new Error("not found"), { statusCode: 404 });
        return { statusCode: 201 };
      },
    );
    const result = await sendPush([one, two, three], {
      kind: "curator",
      title: "2 waiting on you",
      url: "/curator",
    });
    expect(result).toEqual({ sent: 1, gone: 2, failed: 0 });
    expect((await readDevices()).map((d) => d.id)).toEqual([three.id]);
  });

  it("never throws on a network failure, and says it once per kind without secrets", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const phone = await device(1);
    webPush.sendNotification.mockRejectedValue(
      Object.assign(new Error(`connect failed ${PRIVATE}`), {
        code: "ENOTFOUND",
      }),
    );
    const message = { kind: "imports" as const, title: "x", url: "/" };
    const first = await sendPush([phone], message);
    await sendPush([phone], message);
    expect(first.failed).toBe(1);
    expect(first.error).toBe(
      "fcm.googleapis.com could not be reached (ENOTFOUND)",
    );
    expect(warn).toHaveBeenCalledTimes(1);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).not.toContain(PRIVATE);
    expect(logged).toContain("imports");
    /* Another kind is said on its own; a success lets the kind speak again. */
    await sendPush([phone], { ...message, kind: "curator" });
    expect(warn).toHaveBeenCalledTimes(2);
    webPush.sendNotification.mockResolvedValue({ statusCode: 201 });
    await sendPush([phone], message);
    webPush.sendNotification.mockRejectedValue(new Error("down"));
    await sendPush([phone], message);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(await readDevices()).toHaveLength(1);
  });
});

describe("the kitchen timers' clock", () => {
  let now: number;
  let armed: { fn: () => void; ms: number } | undefined;
  let sent: { device: string; title: string; body?: string }[];

  function clock(file = path.join(settings, "push", "timers.json")) {
    return new TimerClock({
      file,
      now: () => now,
      devices: () => readDevices(),
      send: async (target, message) => {
        sent.push({
          device: target.id,
          title: message.title,
          body: message.body,
        });
        return { sent: 1, gone: 0, failed: 0 };
      },
      setTimer: (fn, ms) => {
        armed = { fn, ms };
        return armed;
      },
      clearTimer: () => {
        armed = undefined;
      },
    });
  }

  const request = (
    over: Partial<Parameters<TimerClock["schedule"]>[1]> = {},
  ) => ({
    timer: "step-5-0",
    url: "/recipe/onion-soup?cook=1",
    label: "Step 5 · 25 minutes",
    recipe: "Onion Soup",
    endsAt: now + 25 * 60_000,
    ...over,
  });

  beforeEach(() => {
    now = Date.UTC(2026, 11, 19, 18, 0, 0);
    armed = undefined;
    sent = [];
  });

  it("rings the device at its end, and arms for the next", async () => {
    const phone = await device(1);
    const timers = clock();
    expect(await timers.schedule(phone, request())).toEqual({
      scheduled: true,
    });
    expect(armed?.ms).toBe(25 * 60_000);
    now += 25 * 60_000;
    await timers.start();
    expect(sent).toEqual([
      {
        device: phone.id,
        title: "Timer done: Step 5 · 25 minutes",
        body: "Onion Soup",
      },
    ]);
    expect(await timers.list()).toEqual([]);
    expect(armed).toBeUndefined();
  });

  it("survives a restart: due ones sent late, over ten minutes dropped", async () => {
    const phone = await device(1);
    const before = clock();
    await before.schedule(phone, request({ timer: "a", endsAt: now + 60_000 }));
    await before.schedule(
      phone,
      request({ timer: "b", endsAt: now + 5 * 60_000 }),
    );
    await before.schedule(
      phone,
      request({ timer: "c", endsAt: now + 60 * 60_000 }),
    );
    before.stop();
    /* The editor is down; it comes back 16 minutes later. */
    now += 16 * 60_000;
    const after = clock();
    await after.start();
    /* a: 15 minutes late (dropped); b: 11 minutes late (dropped). */
    expect(sent).toEqual([]);
    expect((await after.list()).map((t) => t.timer)).toEqual(["c"]);
    expect(armed?.ms).toBe(44 * 60_000);
    /* Down again, back 3 minutes after c ended: sent, saying so. */
    after.stop();
    now += 47 * 60_000;
    const again = clock();
    await again.start();
    expect(sent).toEqual([
      {
        device: phone.id,
        title: "Timer done: Step 5 · 25 minutes",
        body: "Onion Soup · 3 min late: the editor was restarting.",
      },
    ]);
    expect(LATE_MS).toBe(10 * 60_000);
  });

  it("takes a timer back on pause or cancel, and replaces it on resume", async () => {
    const phone = await device(1);
    const timers = clock();
    await timers.schedule(phone, request());
    expect(
      await timers.cancel(phone.id, "step-5-0", "/recipe/onion-soup"),
    ).toBe(true);
    expect(await timers.list()).toEqual([]);
    expect(
      await timers.cancel(phone.id, "step-5-0", "/recipe/onion-soup"),
    ).toBe(false);
    await timers.schedule(phone, request({ endsAt: now + 60_000 }));
    await timers.schedule(phone, request({ endsAt: now + 120_000 }));
    expect((await timers.list()).map((t) => t.endsAt)).toEqual([now + 120_000]);
  });

  it("schedules nothing for a device with Timers off, and rings none turned off since", async () => {
    const quiet = await device(1, { timers: false });
    const timers = clock();
    expect(await timers.schedule(quiet, request())).toEqual({
      scheduled: false,
      reason: "timers-off",
    });
    const phone = await device(2);
    await timers.schedule(phone, request());
    await updateDeviceKinds("cook@example.com", phone.id, { timers: false });
    now += 26 * 60_000;
    await timers.start();
    expect(sent).toEqual([]);
  });

  it("forgets the timers of a device that was removed", async () => {
    const phone = await device(1);
    const timers = clock();
    await timers.schedule(phone, request());
    await removeDevices({ ids: [phone.id] });
    now += 26 * 60_000;
    await timers.start();
    expect(sent).toEqual([]);
    expect(await timers.list()).toEqual([]);
  });

  it("rings again until it is stopped, ten minutes at most", async () => {
    const phone = await device(1);
    const timers = clock();
    await timers.schedule(
      phone,
      request({ keepRinging: true, run: "r1", endsAt: now + 60_000 }),
    );
    now += 60_000;
    await timers.start();
    expect(sent).toHaveLength(1);
    expect(armed?.ms).toBe(RING_EVERY_MS);
    for (let i = 0; i < 2; i++) {
      now += RING_EVERY_MS;
      await timers.start();
    }
    expect(sent.map(({ body }) => body)).toEqual([
      "Onion Soup",
      "Onion Soup",
      "Onion Soup · 1 min ago",
    ]);
    /* A stop meant for an earlier run leaves it; this run's takes it out. */
    const url = "/recipe/onion-soup";
    expect(await timers.cancel(phone.id, "step-5-0", url, "r0")).toBe(false);
    expect(await timers.cancel(phone.id, "step-5-0", url, "r1")).toBe(true);
    expect(armed).toBeUndefined();

    /* Never stopped: twenty pushes, then nothing. */
    sent = [];
    await timers.schedule(phone, request({ keepRinging: true, endsAt: now }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    for (let i = 0; i < 40; i++) {
      now += RING_EVERY_MS;
      await timers.start();
    }
    expect(sent).toHaveLength(20);
    expect(await timers.list()).toEqual([]);
  });

  it("+5 min on the notification: the next run in its place, once", async () => {
    const phone = await device(1);
    const timers = clock();
    await timers.schedule(
      phone,
      request({ keepRinging: true, run: "r1", endsAt: now }),
    );
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const more = (from: string, run: string, was: string[] = []) =>
      timers.extend(phone, {
        ...request({ keepRinging: true, run, was, endsAt: now + 5 * 60_000 }),
        run,
        from,
      });
    expect(await more("r1", "r2")).toEqual({ scheduled: true, run: "r2" });
    const [moved] = await timers.list();
    expect(moved).toMatchObject({
      run: "r2",
      was: ["r1"],
      endsAt: now + 5 * 60_000,
    });
    /* It no longer rings for the old end. */
    expect(moved.againAt).toBeUndefined();
    expect(armed?.ms).toBe(5 * 60_000);

    /* The same tap sent again, a minute later: still the first end. */
    now += 60_000;
    expect(await more("r1", "r2-late")).toEqual({ scheduled: true, run: "r2" });
    expect(await timers.list()).toEqual([moved]);

    /* It rings with what the next "+5 min" needs. */
    now += 4 * 60_000;
    await timers.start();
    expect(timerMessage((await timers.list())[0], now)).toMatchObject({
      run: "r2",
      was: ["r1"],
      label: "Step 5 · 25 minutes",
      recipe: "Onion Soup",
    });
    expect(await more("r2", "r3", ["r1"])).toEqual({
      scheduled: true,
      run: "r3",
    });
    expect((await timers.list())[0].was).toEqual(["r1", "r2"]);
    /* Stopping the run it was leaves it; stopping this one takes it out. */
    const url = "/recipe/onion-soup";
    expect(await timers.cancel(phone.id, "step-5-0", url, "r2")).toBe(false);
    expect(await timers.cancel(phone.id, "step-5-0", url, "r3")).toBe(true);
  });

  it("+5 min puts back a timer that alerted once, and leaves one that moved on", async () => {
    const phone = await device(1);
    const timers = clock();
    const more = (from: string) =>
      timers.extend(phone, {
        ...request({ endsAt: now + 5 * 60_000 }),
        run: "late",
        from,
      });
    await timers.schedule(phone, request({ run: "r1", endsAt: now }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(await timers.list()).toEqual([]);
    expect(await more("r1")).toEqual({ scheduled: true, run: "late" });

    /* Started again on the page: a tap on the old alert changes nothing. */
    await timers.schedule(phone, request({ run: "r9" }));
    expect(await more("r1")).toEqual({ scheduled: false, reason: "moved" });
    expect((await timers.list()).map(({ run }) => run)).toEqual(["r9"]);

    const quiet = await device(2, { timers: false });
    expect(
      await timers.extend(quiet, { ...request(), run: "b", from: "a" }),
    ).toEqual({ scheduled: false, reason: "timers-off" });
  });

  it("checks what +5 min sends", () => {
    const ok = {
      timer: "step-1-0",
      url: "/recipe/x?cook=1",
      label: "Step 1 · 5 minutes",
      remainingMs: 5 * 60_000,
      run: "2000",
      from: "1000",
      was: ["500"],
    };
    expect(parseExtendRequest(ok)).toMatchObject({
      run: "2000",
      from: "1000",
      was: ["500"],
    });
    for (const bad of [
      { run: undefined },
      { from: "2000" },
      { from: "a b" },
      { was: "500" },
      { was: ["a b"] },
      { was: Array.from({ length: 21 }, String) },
      { remainingMs: -1 },
    ]) {
      expect(parseExtendRequest({ ...ok, ...bad })).toBeUndefined();
    }
  });

  it("goes on ringing over a restart, and not on a device with Timers turned off", async () => {
    const phone = await device(1);
    const before = clock();
    await before.schedule(
      phone,
      request({ keepRinging: true, endsAt: now + 1000 }),
    );
    now += 1000;
    await before.start();
    before.stop();
    now += 2 * 60_000;
    await clock().start();
    expect(sent.map(({ body }) => body)).toEqual([
      "Onion Soup",
      "Onion Soup · 2 min ago",
    ]);
    await updateDeviceKinds("cook@example.com", phone.id, { timers: false });
    now += RING_EVERY_MS;
    const after = clock();
    await after.start();
    expect(sent).toHaveLength(2);
    expect(await after.list()).toEqual([]);
  });

  it("checks what a page sends, and sets the end by the server's clock", () => {
    const at = Date.now();
    const ok = {
      timer: "step-1-0",
      url: "/recipe/x?cook=1",
      label: "Step 1 · 5 minutes",
      remainingMs: 5 * 60_000,
    };
    expect(parseTimerRequest(ok, at)).toEqual({
      timer: "step-1-0",
      url: "/recipe/x?cook=1",
      label: "Step 1 · 5 minutes",
      endsAt: at + 5 * 60_000,
    });
    /* A page's own end time is not taken: its clock may be off. */
    expect(
      parseTimerRequest({ ...ok, remainingMs: undefined, endsAt: at }, at),
    ).toBeUndefined();
    expect(
      parseTimerRequest({ ...ok, url: "https://evil.example/" }, at),
    ).toBeUndefined();
    expect(
      parseTimerRequest({ ...ok, url: "//evil.example/" }, at),
    ).toBeUndefined();
    expect(
      parseTimerRequest({ ...ok, remainingMs: 3 * 24 * 3600_000 }, at),
    ).toBeUndefined();
    expect(parseTimerRequest({ ...ok, remainingMs: -1 }, at)).toBeUndefined();
    expect(parseTimerRequest({ ...ok, timer: "a b" }, at)).toBeUndefined();
    expect(
      parseTimerRequest({ ...ok, run: "1766577600000", keepRinging: true }, at),
    ).toMatchObject({ run: "1766577600000", keepRinging: true });
    expect(parseTimerRequest({ ...ok, run: "a b" }, at)).toBeUndefined();
    expect(parseTimerRequest({ ...ok, keepRinging: 1 }, at)).toBeUndefined();
  });

  it("words the notification, tagged per page and timer", () => {
    const message = timerMessage(
      {
        device: "d",
        timer: "step-2-1",
        url: "/recipe/x?cook=1",
        label: "Step 2 · 10 minutes",
        endsAt: 1000,
      },
      1000,
    );
    expect(message).toEqual({
      kind: "timers",
      title: "Timer done: Step 2 · 10 minutes",
      body: undefined,
      url: "/recipe/x?cook=1",
      tag: "timer:/recipe/x:step-2-1",
      timer: "step-2-1",
    });
  });
});

describe("the job alerts", () => {
  const job = (over: Partial<JobMeta>): JobMeta =>
    ({
      id: "01JOB",
      kind: "import-url",
      label: "https://example.com/onion-soup",
      status: "done",
      tier: "interactive",
      resources: [],
      pid: 1,
      host: "h",
      pidns: null,
      nonce: "n",
      queuedAt: 0,
      spec: {},
      ...over,
    }) as JobMeta;

  it("says an import done, to the recipe", () => {
    expect(
      importAlert(job({ result: { slug: "onion-soup", name: "Onion Soup" } })),
    ).toEqual({
      kind: "imports",
      title: "Imported Onion Soup",
      url: "/recipe/onion-soup",
      tag: "import:01JOB",
    });
  });

  it("says an import failed, to the job, without a URL's credentials", () => {
    const alert = importAlert(
      job({
        status: "failed",
        label: "https://user:pw@example.com/x",
        error: {
          code: "import_failed",
          message: "example.com answered HTTP 403",
        },
      }),
    );
    expect(alert).toMatchObject({
      kind: "imports",
      title: "Import failed: example.com answered HTTP 403",
      url: "/jobs/01JOB",
    });
    expect(alert?.body).toContain("example.com/x");
    expect(alert?.body).not.toContain("pw@");
  });

  it("counts a roundup or a batch, to the job", () => {
    expect(
      importAlert(
        job({
          kind: "import-list",
          result: {
            title: "Cookie Palooza",
            results: [
              { status: "imported", slug: "a", name: "A" },
              { status: "imported", slug: "b", name: "B" },
              { status: "existing", slug: "c" },
              { status: "failed" },
            ],
          },
        }),
      ),
    ).toMatchObject({
      title: "Imported 2 recipes, 1 failed",
      body: "Cookie Palooza",
      url: "/jobs/01JOB",
    });
    expect(
      importAlert(
        job({
          kind: "form-batch",
          result: {
            batch: true,
            recipes: [{ status: "imported", slug: "a", name: "A" }],
          },
        }),
      ),
    ).toMatchObject({ title: "Imported A", url: "/recipe/a" });
  });

  it("says nothing for a dry run, a cancel, a form's read or another kind", () => {
    expect(
      importAlert(job({ result: { dryRun: true, slug: "x" } })),
    ).toBeUndefined();
    expect(importAlert(job({ status: "cancelled" }))).toBeUndefined();
    expect(importAlert(job({ status: "interrupted" }))).toBeUndefined();
    expect(
      importAlert(job({ kind: "form-url", result: { slug: "x" } })),
    ).toBeUndefined();
    expect(importAlert(job({ kind: "reindex" }))).toBeUndefined();
  });

  it("sends an import's alert only to devices with Imports on, and nothing without keys", async () => {
    await device(1, { imports: false });
    const two = await device(2);
    const meta = job({ result: { slug: "onion-soup", name: "Onion Soup" } });
    await alertJobEnded(settings, meta);
    expect(webPush.sendNotification).not.toHaveBeenCalled();
    setEnv(KEYS);
    await alertJobEnded(settings, meta);
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);
    expect(webPush.sendNotification.mock.calls[0][0].endpoint).toBe(
      two.endpoint,
    );
  });

  it("sends the recipe's photo, when it was sent and what was seen since", async () => {
    setEnv({ ...KEYS, CONTENT_DIRECTORY: settings });
    await device(1);
    const recipe = path.join(settings, "recipes", "data", "onion-soup");
    mkdirSync(recipe, { recursive: true });
    writeFileSync(
      path.join(recipe, "recipe.json"),
      JSON.stringify({ name: "Onion Soup", date: 1, image: "the soup.jpg" }),
    );
    await markSeen([{ tag: "import:00JOB", at: 5 }]);
    const before = Date.now();
    await alertJobEnded(
      settings,
      job({ result: { slug: "onion-soup", name: "Onion Soup" } }),
    );
    const sent = JSON.parse(webPush.sendNotification.mock.calls[0][1]);
    expect(sent.image).toBe(
      "/image/uploads/recipe/onion-soup/uploads/the%20soup.jpg/the%20soup-w640q75.webp",
    );
    expect(sent.at).toBeGreaterThanOrEqual(before);
    expect(sent.seen).toContainEqual({ tag: "import:00JOB", at: 5 });
  });

  it("never throws, whatever the sender does", async () => {
    setEnv(KEYS);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await device(1);
    webPush.sendNotification.mockRejectedValue(new Error("boom"));
    await expect(
      alertJobEnded(settings, job({ result: { slug: "x", name: "X" } })),
    ).resolves.toBeUndefined();
  });
});

describe("alerts seen on another device", () => {
  const T = 1_766_000_000_000;

  it("keeps the latest time for each, never one still to come", async () => {
    expect(await seenAlerts(settings, T)).toEqual([
      /* Nothing waits on the curator here, so its count so far is seen. */
      { tag: "curator-waiting", at: T },
    ]);
    await markSeen([{ tag: "import:01JOB", at: T - 500 }], T);
    await markSeen(
      [
        { tag: "import:01JOB", at: T - 900 },
        { tag: "import:02JOB", at: T + 60_000 },
      ],
      T,
    );
    expect(await seenAlerts(settings, T + 1)).toEqual([
      { tag: "curator-waiting", at: T + 1 },
      { tag: "import:02JOB", at: T },
      { tag: "import:01JOB", at: T - 500 },
    ]);
  });

  it("takes only its own tags, and so many", () => {
    expect(
      parseSeen([
        { tag: "import:01JOB", at: 1, more: "x" },
        { tag: "timer:/recipe/x:step-1-0", at: 1 },
        { tag: "import:../x", at: 1 },
        { tag: "import:01JOB", at: "1" },
        null,
      ]),
    ).toEqual([{ tag: "import:01JOB", at: 1 }]);
    expect(parseSeen("x")).toEqual([]);
    const many = Array.from({ length: 50 }, (_, at) => ({
      tag: `import:${at}`,
      at,
    }));
    expect(parseSeen(many)).toHaveLength(SEEN_MAX);
  });
});

describe("the private key", () => {
  it("is redacted from job logs like any secret", () => {
    setEnv(KEYS);
    expect(redactUrlText(`signing with ${PRIVATE} now`)).not.toContain(PRIVATE);
  });

  it("is in none of the files a device or timer writes", async () => {
    setEnv(KEYS);
    const phone = await device(1);
    await sendPush([phone], { kind: "test", title: "t", url: "/" });
    const text = readFileSync(
      path.join(settings, "push", "devices.json"),
      "utf8",
    );
    expect(text).not.toContain(PRIVATE);
  });
});
