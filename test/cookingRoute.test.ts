// @vitest-environment node
//
// `/api/cooking` and a shared timer's alerts (`docs/cook-another-screen.md`),
// through the routes: who may ask, and that a Stop on one screen, or on its
// notification, takes back the other's alert. No push service is reached.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("web-push", () => ({
  sendNotification: vi.fn(),
  generateVAPIDKeys: vi.fn(),
}));

import { auth } from "./stub_auth.js";
import { PUSH_ENV } from "../websites/recipe-website/editor/controller/push/config";
import { saveDevice } from "../websites/recipe-website/editor/controller/push/store";
import {
  resetTimerClock,
  timerClock,
} from "../websites/recipe-website/editor/controller/push/timers";
import { sessionKeyOf } from "../websites/recipe-website/editor/src/pwa/sessionKey";
import type {
  CookingAnswer,
  CookingVisit,
} from "recipe-website-common/util/cookingShare";

const { POST } =
  await import("../websites/recipe-website/editor/src/app/api/cooking/route");
const events =
  await import("../websites/recipe-website/editor/src/app/api/cooking/events/route");
const timerRoute =
  await import("../websites/recipe-website/editor/src/app/api/push/timer/route");

const COOK = "cook@example.com";
const OWNER = sessionKeyOf(`id-${COOK}`);
const PAGE = "/recipe/lemon-tart";
const KEY = `timer:${PAGE}#step-1-0`;

function request(
  url: string,
  body: unknown,
  method = "POST",
  site = "same-origin",
) {
  return new Request(`http://editor${url}`, {
    method,
    headers: { "content-type": "application/json", "sec-fetch-site": site },
    body: JSON.stringify(body),
  });
}

const visit = async (over: Partial<CookingVisit>, id = "phone-screen") => {
  const response = await POST(
    request("/api/cooking", {
      owner: OWNER,
      screen: { id, kind: "phone" },
      changes: [],
      ...over,
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as CookingAnswer,
  };
};

const timer = (endsAt: number) => ({
  id: `${PAGE}#step-1-0`,
  label: "Step 1 · 10 minutes",
  text: "10 minutes",
  seconds: 600,
  recipe: "Lemon Tart",
  page: PAGE,
  endsAt,
});
const dish = {
  dish: {
    slug: "lemon-tart",
    name: "Lemon Tart",
    about: "lemon-tart",
    query: "scale=2",
    step: 1,
    of: 6,
    started: true,
    at: Date.now(),
  },
};

let settings: string;
beforeEach(() => {
  settings = mkdtempSync(path.join(tmpdir(), "cooking-routes-"));
  vi.stubEnv("SETTINGS_DIRECTORY", settings);
  vi.stubEnv(PUSH_ENV.publicKey, `B${"x".repeat(86)}`);
  vi.stubEnv(PUSH_ENV.privateKey, "p".repeat(43));
  vi.stubEnv(PUSH_ENV.subject, "mailto:cook@example.com");
  auth.mockResolvedValue({
    user: { id: `id-${COOK}`, email: COOK },
    session: { id: "s", expiresAt: new Date(Date.now() + 3600_000) },
  });
  resetTimerClock();
});
afterEach(() => {
  resetTimerClock();
  vi.unstubAllEnvs();
  rmSync(settings, { recursive: true, force: true });
});

const endpointOf = (n: number) =>
  `https://fcm.googleapis.com/fcm/send/cooking-${n}`;
const device = (n: number) =>
  saveDevice({
    owner: { user: COOK, userId: `id-${COOK}`, session: "s" },
    subscription: {
      endpoint: endpointOf(n),
      keys: {
        p256dh: `BKey${"a".repeat(80)}${n}`,
        auth: `auth${"b".repeat(18)}${n}`,
      },
    },
    label: "Phone",
  });

/** A phone that cooks, and a tablet that has carried on, each with alerts. */
async function together(endsAt: number) {
  await device(1);
  await device(2);
  const phone = {
    id: "phone-screen",
    kind: "phone" as const,
    endpoint: endpointOf(1),
    keepRinging: true,
  };
  const tablet = {
    id: "tablet-screen",
    kind: "tablet" as const,
    endpoint: endpointOf(2),
  };
  const { body } = await visit({
    screen: phone,
    changes: [{ key: "dish:lemon-tart", rev: 0, value: dish }],
  });
  await visit({ screen: tablet, join: body.kitchen!.id });
  const { body: now } = await visit({
    screen: tablet,
    changes: [{ key: KEY, rev: 0, value: timer(endsAt) }],
  });
  return {
    phone,
    tablet,
    rev: now.kitchen!.entries.find(({ key }) => key === KEY)!.rev,
  };
}

describe("/api/cooking", () => {
  it("is a signed-in person's, from this editor's own pages", async () => {
    expect((await visit({ owner: "someone-elses" })).status).toBe(409);
    const elsewhere = await POST(
      request("/api/cooking", {}, "POST", "cross-site"),
    );
    expect(elsewhere.status).toBe(401);
    auth.mockResolvedValue(null);
    expect((await visit({})).status).toBe(401);
    const stream = await events.GET(
      new Request("http://editor/api/cooking/events"),
    );
    expect(stream.status).toBe(401);
  });

  it("answers what another screen has, and says when it changes", async () => {
    const abort = new AbortController();
    const stream = await events.GET(
      new Request("http://editor/api/cooking/events", { signal: abort.signal }),
    );
    const reader = stream.body!.getReader();
    const next = async () =>
      new TextDecoder().decode((await reader.read()).value);
    const first = await next();
    const { body } = await visit({
      changes: [{ key: "dish:lemon-tart", rev: 0, value: dish }],
    });
    const second = await next();
    expect(second).not.toBe(first);
    expect(second).toContain(body.version);
    abort.abort();
    const { body: tablet } = await visit({
      screen: { id: "tablet-screen", kind: "tablet" },
    });
    expect(tablet).toMatchObject({
      kitchen: null,
      others: [{ on: "phone", entries: [{ key: "dish:lemon-tart" }] }],
    });
  });
});

describe("a shared timer's alerts", () => {
  it("are asked for on the other screen, and taken back when it is stopped", async () => {
    const endsAt = Date.now() + 600_000;
    const { tablet, rev } = await together(endsAt);
    /* The tablet's own are its page's to ask for (`TimerPush`). */
    expect(await timerClock().list()).toMatchObject([
      {
        timer: "step-1-0",
        url: `${PAGE}?scale=2&cook=1`,
        label: "Step 1 · 10 minutes",
        run: String(endsAt),
        keepRinging: true,
      },
    ]);
    await visit({ screen: tablet, changes: [{ key: KEY, rev, value: null }] });
    expect(await timerClock().list()).toEqual([]);
  });

  it("Stop on the phone's notification stops it for the tablet", async () => {
    const endsAt = Date.now() + 600_000;
    const { tablet } = await together(endsAt);
    const ask = async () => {
      const answer = await timerRoute.POST(
        request("/api/push/timer", {
          endpoint: endpointOf(1),
          timer: "step-1-0",
          url: PAGE,
          run: String(endsAt),
          rings: true,
        }),
      );
      return ((await answer.json()) as { rings: boolean }).rings;
    };
    expect(await ask()).toBe(true);
    await timerRoute.DELETE(
      request(
        "/api/push/timer",
        {
          endpoint: endpointOf(1),
          timer: "step-1-0",
          url: `${PAGE}?cook=1`,
          run: String(endsAt),
          gone: true,
        },
        "DELETE",
      ),
    );
    expect(await ask()).toBe(false);
    const { body } = await visit({ screen: tablet });
    expect(body.kitchen!.entries.map(({ key }) => key)).toEqual([
      "dish:lemon-tart",
    ]);
  });
});
