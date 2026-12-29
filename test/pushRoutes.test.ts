// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * 69n review: `/api/push/*` with the routes' own guard — a session from
 * this editor's own pages, never another user's device — plus the curator
 * alert and the page's key check. `web-push` is mocked: no push service is
 * ever reached.
 */
const webPush = vi.hoisted(() => ({
  sendNotification: vi.fn(),
  generateVAPIDKeys: vi.fn(),
}));
vi.mock("web-push", () => webPush);

const curator = vi.hoisted(() => ({
  conversationHeld: vi.fn(),
  readReviewFile: vi.fn(),
  curatorWaitingCount: vi.fn(),
}));
vi.mock(
  "../websites/recipe-website/editor/controller/agent/curator",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    conversationHeld: curator.conversationHeld,
  }),
);
vi.mock(
  "../websites/recipe-website/editor/controller/agent/reviewStore",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    readReviewFile: curator.readReviewFile,
  }),
);
vi.mock(
  "../websites/recipe-website/editor/controller/agent/waitingCount",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    curatorWaitingCount: curator.curatorWaitingCount,
  }),
);

import { auth, liveSessionIds } from "./stub_auth.js";
import { PUSH_ENV } from "../websites/recipe-website/editor/controller/push/config";
import {
  readDevices,
  saveDevice,
  sessionHash,
} from "../websites/recipe-website/editor/controller/push/store";
import { resetTimerClock } from "../websites/recipe-website/editor/controller/push/timers";
import { resetDinnerPushes } from "../websites/recipe-website/editor/controller/push/dinners";
import { curatorAlert } from "../websites/recipe-website/editor/controller/push/alerts";
import {
  keyBytes,
  keyMatches,
} from "../websites/recipe-website/editor/src/pwa/pushClient";
import type { JobMeta } from "../websites/recipe-website/editor/controller/jobs/store";

const subscriptionRoute =
  await import("../websites/recipe-website/editor/src/app/api/push/subscription/route");
const testRoute =
  await import("../websites/recipe-website/editor/src/app/api/push/test/route");
const timerRoute =
  await import("../websites/recipe-website/editor/src/app/api/push/timer/route");
const dinnerRoute =
  await import("../websites/recipe-website/editor/src/app/api/push/dinner/route");
const seenRoute =
  await import("../websites/recipe-website/editor/src/app/api/push/seen/route");

const PUBLIC = `B${"x".repeat(86)}`;
const COOK = "cook@example.com";
const OTHER = "other@example.com";

const subscription = (n: number) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/route-${n}`,
  keys: {
    p256dh: `BKey${"a".repeat(80)}${n}`,
    auth: `auth${"b".repeat(18)}${n}`,
  },
});

function signedIn(email: string | null, sessionId = `s-${email}`) {
  auth.mockResolvedValue(
    email
      ? {
          user: { id: `id-${email}`, email },
          session: {
            id: sessionId,
            expiresAt: new Date(Date.now() + 3600_000),
          },
        }
      : null,
  );
}

function request(
  method: string,
  url: string,
  body: unknown,
  site: string | null = "same-origin",
) {
  return new Request(`http://editor${url}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(site ? { "sec-fetch-site": site } : {}),
    },
    body: JSON.stringify(body),
  });
}

let settings: string;

beforeEach(() => {
  settings = mkdtempSync(path.join(tmpdir(), "push-routes-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settings);
  vi.stubEnv(PUSH_ENV.publicKey, PUBLIC);
  vi.stubEnv(PUSH_ENV.privateKey, "p".repeat(43));
  vi.stubEnv(PUSH_ENV.subject, "mailto:cook@example.com");
  auth.mockReset();
  signedIn(COOK);
  liveSessionIds.mockReset();
  liveSessionIds.mockImplementation(async (userId: string) => [
    `s-${userId.slice(3)}`,
  ]);
  webPush.sendNotification.mockReset();
  webPush.sendNotification.mockResolvedValue({ statusCode: 201 });
  for (const fn of Object.values(curator)) fn.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(settings, { recursive: true, force: true });
});

async function deviceOf(email: string, n: number) {
  const saved = await saveDevice({
    owner: {
      user: email,
      userId: `id-${email}`,
      session: sessionHash(`s-${email}`),
    },
    subscription: subscription(n),
    label: "Phone",
  });
  if (!saved) throw new Error("not saved");
  return saved;
}

describe("/api/push/subscription", () => {
  it("is 404 without keys", async () => {
    vi.stubEnv(PUSH_ENV.publicKey, "");
    const response = await subscriptionRoute.PUT(
      request("PUT", "/api/push/subscription", {
        subscription: subscription(1),
      }),
    );
    expect(response.status).toBe(404);
  });

  it("is 401 with no session, and from another site", async () => {
    signedIn(null);
    expect(
      (
        await subscriptionRoute.PUT(
          request("PUT", "/api/push/subscription", {
            subscription: subscription(1),
          }),
        )
      ).status,
    ).toBe(401);
    signedIn(COOK);
    expect(
      (
        await subscriptionRoute.PUT(
          request(
            "PUT",
            "/api/push/subscription",
            { subscription: subscription(1) },
            "cross-site",
          ),
        )
      ).status,
    ).toBe(401);
    expect(await readDevices()).toEqual([]);
  });

  it("saves this sign-in's device, and refuses an endpoint that isn't a push service's", async () => {
    const ok = await subscriptionRoute.PUT(
      request("PUT", "/api/push/subscription", {
        subscription: subscription(1),
      }),
    );
    expect(ok.status).toBe(200);
    const [stored] = await readDevices();
    expect(stored).toMatchObject({
      user: COOK,
      userId: `id-${COOK}`,
      session: sessionHash(`s-${COOK}`),
    });
    const lan = await subscriptionRoute.PUT(
      request("PUT", "/api/push/subscription", {
        subscription: { ...subscription(2), endpoint: "https://192.168.1.1/x" },
      }),
    );
    expect(lan.status).toBeGreaterThanOrEqual(400);
    expect(lan.status).toBeLessThan(500);
    expect(await readDevices()).toHaveLength(1);
  });

  it("a refresh of a device removed elsewhere answers removed, and makes nothing", async () => {
    const response = await subscriptionRoute.PUT(
      request("PUT", "/api/push/subscription", {
        subscription: subscription(1),
        refresh: true,
      }),
    );
    expect(await response.json()).toMatchObject({ removed: true });
    expect(await readDevices()).toEqual([]);
  });

  it("never changes or removes another user's device", async () => {
    const theirs = await deviceOf(OTHER, 1);
    const patch = await subscriptionRoute.PATCH(
      request("PATCH", "/api/push/subscription", {
        endpoint: theirs.endpoint,
        kinds: { imports: false },
      }),
    );
    expect(patch.status).toBe(404);
    const byId = await subscriptionRoute.DELETE(
      request("DELETE", "/api/push/subscription", { id: theirs.id }),
    );
    expect(await byId.json()).toMatchObject({ removed: 0 });
    const byEndpoint = await subscriptionRoute.DELETE(
      request("DELETE", "/api/push/subscription", {
        endpoint: theirs.endpoint,
      }),
    );
    expect(await byEndpoint.json()).toMatchObject({ removed: 0 });
    const [still] = await readDevices();
    expect(still).toMatchObject({ user: OTHER, kinds: { imports: true } });
  });
});

describe("/api/push/test", () => {
  it("sends one, then waits ten seconds per device; a failure is said in general words", async () => {
    const mine = await deviceOf(COOK, 1);
    const first = await testRoute.POST(
      request("POST", "/api/push/test", { endpoint: mine.endpoint }),
    );
    expect(await first.json()).toEqual({ sent: true });
    const again = await testRoute.POST(
      request("POST", "/api/push/test", { endpoint: mine.endpoint }),
    );
    expect(again.status).toBe(429);
    expect(webPush.sendNotification).toHaveBeenCalledTimes(1);

    vi.spyOn(console, "warn").mockImplementation(() => {});
    const second = await deviceOf(COOK, 2);
    webPush.sendNotification.mockRejectedValue(
      Object.assign(new Error("refused"), { statusCode: 500 }),
    );
    const failed = await testRoute.POST(
      request("POST", "/api/push/test", { endpoint: second.endpoint }),
    );
    expect(failed.status).toBe(502);
    const text = JSON.stringify(await failed.json());
    expect(text).not.toContain("fcm.googleapis.com");
    expect(text).not.toContain("500");
  });

  it("is 404 for another user's device", async () => {
    const theirs = await deviceOf(OTHER, 1);
    const response = await testRoute.POST(
      request("POST", "/api/push/test", { endpoint: theirs.endpoint }),
    );
    expect(response.status).toBe(404);
    expect(webPush.sendNotification).not.toHaveBeenCalled();
  });
});

describe("/api/push/timer", () => {
  it("never schedules or cancels on another user's device", async () => {
    const theirs = await deviceOf(OTHER, 1);
    const post = await timerRoute.POST(
      request("POST", "/api/push/timer", {
        endpoint: theirs.endpoint,
        timer: "step-1-0",
        url: "/recipe/x?cook=1",
        label: "Step 1 · 5 minutes",
        remainingMs: 60_000,
      }),
    );
    expect(await post.json()).toEqual({
      scheduled: false,
      reason: "unknown-device",
    });
    const del = await timerRoute.DELETE(
      request("DELETE", "/api/push/timer", {
        endpoint: theirs.endpoint,
        timer: "step-1-0",
        url: "/recipe/x",
      }),
    );
    expect(await del.json()).toEqual({ cancelled: false });
  });

  it("+5 min from the service worker: once, and the run that waits", async () => {
    const mine = await deviceOf(COOK, 1);
    const more = (over: object = {}) =>
      timerRoute.POST(
        request("POST", "/api/push/timer", {
          endpoint: mine.endpoint,
          timer: "step-1-0",
          url: "/recipe/more?cook=1",
          label: "Step 1 · 5 minutes",
          remainingMs: 5 * 60_000,
          run: "2000",
          from: "1000",
          was: [],
          ...over,
        }),
      );
    const answer = { scheduled: true, run: "2000" };
    expect(await (await more()).json()).toEqual(answer);
    expect(await (await more({ run: "3000" })).json()).toEqual(answer);
    expect(await (await more({ from: "1500" })).json()).toEqual({
      scheduled: false,
      reason: "moved",
    });
    expect((await more({ run: undefined })).status).toBe(400);
    const theirs = await deviceOf(OTHER, 2);
    expect(
      await (await more({ endpoint: theirs.endpoint })).json(),
    ).toMatchObject({ reason: "unknown-device" });
    resetTimerClock();
  });

  it("is 401 from another site", async () => {
    const mine = await deviceOf(COOK, 1);
    const response = await timerRoute.POST(
      request(
        "POST",
        "/api/push/timer",
        {
          endpoint: mine.endpoint,
          timer: "step-1-0",
          url: "/recipe/x?cook=1",
          label: "Step 1 · 5 minutes",
          remainingMs: 60_000,
        },
        "cross-site",
      ),
    );
    expect(response.status).toBe(401);
  });
});

describe("/api/push/dinner", () => {
  const eat = Date.now() + 3 * 3600_000;
  const meal = {
    about: "sunday",
    url: "/group/sunday?mode=cook",
    at: 1110,
    eat,
    dishes: [
      {
        key: "recipe:rice",
        name: "Rice",
        steps: [
          { step: 1, text: "Simmer.", parts: [{ kind: "stove", min: 45 }] },
        ],
      },
    ],
    started: {},
  };
  const send = (
    method: "PUT" | "POST" | "DELETE",
    body: object,
    site?: string | null,
  ) => dinnerRoute[method](request(method, "/api/push/dinner", body, site));
  afterEach(() => resetDinnerPushes());

  it("keeps a meal, answers its buttons, and forgets it", async () => {
    const { endpoint } = await deviceOf(COOK, 1);
    const kept = await send("PUT", { endpoint, now: Date.now(), meal });
    expect(await kept.json()).toEqual({ scheduled: true });
    const late = { endpoint, about: "sunday", eat, did: "late" };
    const answer = await send("POST", { ...late, key: "recipe:rice/1" });
    expect((await answer.json()).dinner).toMatchObject({
      about: "sunday",
      at: 1120,
      eat: eat + 10 * 60_000,
    });
    const gone = await send("DELETE", { endpoint, about: "sunday" });
    expect(await gone.json()).toEqual({ forgotten: true });
    const after = await send("POST", { ...late, key: "recipe:rice/1" });
    expect(await after.json()).toEqual({ dinner: null });
  });

  it("does nothing on another user's device, or from another site", async () => {
    const { endpoint } = await deviceOf(OTHER, 1);
    const put = { endpoint, now: Date.now(), meal };
    expect(await (await send("PUT", put)).json()).toEqual({ scheduled: false });
    const answer = await send("POST", {
      endpoint,
      about: "sunday",
      eat,
      did: "move",
    });
    expect(await answer.json()).toEqual({ dinner: null });
    const mine = (await deviceOf(COOK, 2)).endpoint;
    const elsewhere = { ...put, endpoint: mine };
    expect((await send("PUT", elsewhere, "cross-site")).status).toBe(401);
    expect((await send("PUT", { endpoint: mine })).status).toBe(400);
    expect((await send("POST", { endpoint: mine })).status).toBe(400);
    expect((await send("DELETE", { endpoint: mine })).status).toBe(400);
  });
});

describe("/api/push/seen", () => {
  it("keeps what this device saw and answers all, for this editor's own pages", async () => {
    curator.curatorWaitingCount.mockResolvedValue({ pending: 2, runs: 1 });
    const post = (seen: unknown, site?: string) =>
      seenRoute.POST(request("POST", "/api/push/seen", { seen }, site));
    expect((await post([], "cross-site")).status).toBe(401);
    signedIn(null);
    expect((await post([])).status).toBe(401);
    signedIn(COOK);
    const first = { tag: "import:01JOB", at: 1000 };
    expect((await (await post([first])).json()).seen).toContainEqual(first);
    expect((await (await post(undefined)).json()).seen).toContainEqual(first);
  });
});

describe("the curator alert", () => {
  const run = (over: Partial<JobMeta> = {}): JobMeta =>
    ({
      id: "01RUN",
      kind: "agent",
      status: "done",
      spec: { prompt: "plan dinners for the week" },
      ...over,
    }) as JobMeta;

  it("counts everything waiting when this run left changes of its own", async () => {
    curator.conversationHeld.mockResolvedValue([
      { id: "c1", job: "01RUN" },
      { id: "c2", job: "01RUN" },
      { id: "c0", job: "01EARLIER" },
    ]);
    curator.readReviewFile.mockResolvedValue({ calls: {} });
    curator.curatorWaitingCount.mockResolvedValue({ pending: 5 });
    expect(await curatorAlert(settings, run())).toEqual({
      kind: "curator",
      title: "5 waiting on you",
      body: "2 changes from “plan dinners for the week”",
      url: "/curator",
      tag: "curator-waiting",
    });
  });

  it("says nothing when the run held nothing, or all of it is decided", async () => {
    curator.conversationHeld.mockResolvedValue([
      { id: "c0", job: "01EARLIER" },
    ]);
    curator.readReviewFile.mockResolvedValue({ calls: {} });
    curator.curatorWaitingCount.mockResolvedValue({ pending: 3 });
    expect(await curatorAlert(settings, run())).toBeUndefined();
    curator.conversationHeld.mockResolvedValue([{ id: "c1", job: "01RUN" }]);
    curator.readReviewFile.mockResolvedValue({
      calls: { c1: { decision: "approved" } },
    });
    expect(await curatorAlert(settings, run())).toBeUndefined();
  });

  it("says nothing for another kind, or a run still going or cancelled", async () => {
    curator.conversationHeld.mockResolvedValue([{ id: "c1", job: "01RUN" }]);
    curator.readReviewFile.mockResolvedValue({ calls: {} });
    curator.curatorWaitingCount.mockResolvedValue({ pending: 1 });
    expect(
      await curatorAlert(settings, run({ kind: "import-url" })),
    ).toBeUndefined();
    expect(
      await curatorAlert(settings, run({ status: "running" })),
    ).toBeUndefined();
    expect(
      await curatorAlert(settings, run({ status: "cancelled" })),
    ).toBeUndefined();
    expect(
      await curatorAlert(settings, run({ status: "failed" })),
    ).toMatchObject({
      title: "1 waiting on you",
    });
  });
});

describe("the page's key check (new VAPID keys)", () => {
  const A = "BKey" + "A".repeat(83);
  const B = "BKey" + "B".repeat(83);

  it("matches a subscription made with this key, and not one made with another", () => {
    const made = { options: { applicationServerKey: keyBytes(A).buffer } };
    expect(keyMatches(made as PushSubscription, A)).toBe(true);
    expect(keyMatches(made as PushSubscription, B)).toBe(false);
  });

  it("takes a browser that doesn't say at its word", () => {
    expect(
      keyMatches({ options: undefined } as unknown as PushSubscription, A),
    ).toBe(true);
  });
});
