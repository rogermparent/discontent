import { createHash } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { signIn } from "../support/helpers";
import { expectNoViolations } from "../support/a11y";

/*
 * 69n: push notifications — Settings › Notifications (turn on with the
 * browser's permission granted, a switch per kind, Send a test, turn off),
 * the cook view's timers scheduling their push, a gone device dropped, and
 * sign-out forgetting this device.
 *
 * No push service is reached: `/settings/test-push?on=1` turns push on in
 * this worker's server with keys made there and a sender that records
 * instead of sending, and the page subscribes through a stand-in push
 * manager (`window.__recipePushTest`, honoured only under TEST_MODE), so
 * this runs in `next dev` and a production build alike, with the suite's
 * service workers blocked.
 */

const SLUG = "push-timer-pie";
const NAME = "Push-Timer Pie";

interface TestPushState {
  on: boolean;
  sent: {
    device: string;
    message: { kind: string; title: string; url: string };
  }[];
  devices: { id: string; user: string; kinds: Record<string, boolean> }[];
  timers: {
    device: string;
    timer: string;
    url: string;
    label: string;
    endsAt: number;
    run?: string;
    keepRinging?: boolean;
  }[];
  dinners: {
    device: string;
    about: string;
    url: string;
    eat: number;
    dishes: { key: string; name: string }[];
  }[];
}

async function pushState(request: APIRequestContext, query = "") {
  const response = await request.get(`/settings/test-push${query}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as TestPushState;
}

async function writePie(request: APIRequestContext, token: string) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: NAME,
      slug: SLUG,
      ingredients: ["1 cup flour", "1/2 cup butter"],
      instructions: [
        { text: "Mix the flour and butter. Chill for 30 minutes." },
        { text: "Bake for 50 minutes." },
      ],
    },
  });
  expect(response.status()).toBe(201);
}

/**
 * The stand-in push manager: a subscription with an https endpoint, kept
 * in `localStorage` so it outlives a reload, as a browser's does.
 */
async function standInPushManager(page: Page) {
  await page.addInitScript(() => {
    const KEY = "test-push-subscription";
    interface Stored {
      endpoint: string;
      /** The application server key it was made with, as bytes. */
      key: number[];
    }
    const read = (): Stored | null => {
      try {
        return JSON.parse(localStorage.getItem(KEY) ?? "null") as Stored;
      } catch {
        return null;
      }
    };
    const make = ({ endpoint, key }: Stored) => ({
      endpoint,
      expirationTime: null,
      options: {
        userVisibleOnly: true,
        applicationServerKey: new Uint8Array(key).buffer,
      },
      toJSON: () => ({
        endpoint,
        expirationTime: null,
        keys: {
          p256dh: `BStandIn${"k".repeat(70)}`,
          auth: "standInAuthKey12",
        },
      }),
      unsubscribe: async () => {
        if (read()?.endpoint === endpoint) localStorage.removeItem(KEY);
        return true;
      },
    });
    (window as unknown as { __recipePushTest: unknown }).__recipePushTest = {
      /* Headless Chromium says "denied" whatever the context granted. */
      permission: "granted",
      registration: {
        pushManager: {
          getSubscription: async () => {
            const stored = read();
            return stored ? make(stored) : null;
          },
          subscribe: async ({
            applicationServerKey,
          }: {
            applicationServerKey: Uint8Array;
          }) => {
            if (read()) {
              /* As a browser does: one subscription, one key. */
              throw new DOMException(
                "subscribed with another key",
                "InvalidStateError",
              );
            }
            const stored: Stored = {
              endpoint: `https://push.test.invalid/send/${Math.random()
                .toString(36)
                .slice(2)}`,
              key: [...new Uint8Array(applicationServerKey)],
            };
            localStorage.setItem(KEY, JSON.stringify(stored));
            return make(stored);
          },
        },
      },
    };
  });
}

function deviceIdOf(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex").slice(0, 16);
}

async function endpointOf(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      (
        JSON.parse(
          localStorage.getItem("test-push-subscription") ?? "null",
        ) as {
          endpoint?: string;
        } | null
      )?.endpoint ?? "",
  );
}

/** Signed in, on Settings › Notifications, turned on for this device. */
async function turnedOn(page: Page) {
  await page.goto(`/recipe/${SLUG}`);
  await signIn(page);
  await page.goto("/settings/notifications");
  const panel = page.getByTestId("push-device");
  await expect(panel).toHaveAttribute("data-state", "off");
  const turnOn = page.getByRole("button", { name: "Turn on notifications" });
  await expectHydrated(turnOn);
  await turnOn.click();
  await expect(page.getByTestId("push-status")).toHaveText(
    "Notifications are on for this device.",
  );
  await expect(panel).toHaveAttribute("data-state", "on");
}

test.describe("Push notifications (69n)", () => {
  test.beforeEach(
    async ({ resetData, request, createApiToken, page, context }) => {
      await resetData("two-pages");
      await writePie(request, await createApiToken());
      await pushState(request, "?on=1");
      await context.grantPermissions(["notifications"]);
      await standInPushManager(page);
    },
  );

  test.afterEach(async ({ request }) => {
    await pushState(request, "?off=1");
  });

  test("Settings › Notifications: turn on, a switch per kind, Send a test, turn off", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    await expect(
      page
        .getByRole("complementary", { name: "Settings" })
        .getByRole("link", { name: "Notifications" }),
    ).toHaveAttribute("aria-current", "page");
    for (const kind of ["Timers", "Imports", "Curator"]) {
      await expect(page.getByRole("checkbox", { name: kind })).toBeChecked();
    }
    let state = await pushState(request);
    expect(state.devices).toEqual([
      {
        id: deviceIdOf(await endpointOf(page)),
        user: "admin@nextmail.com",
        kinds: { timers: true, imports: true, curator: true },
      },
    ]);

    /* A switch saves at once, and a reload reads it back. */
    await page.getByRole("checkbox", { name: "Imports" }).click();
    await expect
      .poll(async () => (await pushState(request)).devices[0]?.kinds.imports)
      .toBe(false);
    await page.reload();
    await expect(page.getByTestId("push-device")).toHaveAttribute(
      "data-state",
      "on",
    );
    await expect(
      page.getByRole("checkbox", { name: "Imports" }),
    ).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Curator" })).toBeChecked();

    /* Send a test: one message to this device, whatever its switches. */
    const send = page.getByRole("button", { name: "Send a test" });
    await expectHydrated(send);
    await send.click();
    await expect(page.getByTestId("push-status")).toContainText("Sent.");
    state = await pushState(request);
    expect(
      state.sent.map(({ message }) => [message.kind, message.title]),
    ).toEqual([["test", "Test notification"]]);

    /* Turn off: the editor forgets it, and so does the browser. */
    await page.getByRole("button", { name: "Turn off on this device" }).click();
    await expect(page.getByTestId("push-device")).toHaveAttribute(
      "data-state",
      "off",
    );
    expect((await pushState(request)).devices).toEqual([]);
    expect(await endpointOf(page)).toBe("");
  });

  test("a cook-view timer schedules its push; pause and cancel take it back", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    await page.goto(`/recipe/${SLUG}`);
    const timer = page.getByRole("button", {
      name: /^Start timer: 30 minutes/,
    });
    await expectHydrated(timer);
    const before = Date.now();
    await timer.click();
    await expect
      .poll(async () => (await pushState(request)).timers)
      .toHaveLength(1);
    const [scheduled] = (await pushState(request)).timers;
    expect(scheduled).toMatchObject({
      device: deviceIdOf(await endpointOf(page)),
      timer: expect.stringMatching(/^step-/),
      url: `/recipe/${SLUG}?cook=1`,
      label: "Step 1 · 30 minutes",
      recipe: NAME,
      keepRinging: true,
    });
    expect(scheduled.endsAt).toBeGreaterThanOrEqual(
      before + 30 * 60_000 - 1000,
    );
    expect(scheduled.endsAt).toBeLessThanOrEqual(
      Date.now() + 30 * 60_000 + 1000,
    );

    /* Pause takes it back; resume puts it in again. */
    await page
      .getByRole("button", { name: /^Pause timer: 30 minutes/ })
      .click();
    await expect
      .poll(async () => (await pushState(request)).timers)
      .toHaveLength(0);
    await page
      .getByRole("button", { name: /^Resume timer: 30 minutes/ })
      .click();
    await expect
      .poll(async () => (await pushState(request)).timers)
      .toHaveLength(1);

    /* Cancel from the tray takes it back for good. */
    await page
      .getByTestId("timer-tray")
      .getByRole("button", { name: "Cancel Step 1 · 30 minutes" })
      .click();
    await expect
      .poll(async () => (await pushState(request)).timers)
      .toHaveLength(0);
    expect((await pushState(request)).sent).toEqual([]);
  });

  test("+5 min on the notification moves the timer on the editor and the page", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    await page.goto(`/recipe/${SLUG}`);
    const timer = page.getByRole("button", {
      name: /^Start timer: 30 minutes/,
    });
    await expectHydrated(timer);
    await timer.click();
    await expect
      .poll(async () => (await pushState(request)).timers)
      .toHaveLength(1);
    const [before] = (await pushState(request)).timers;

    /* What `sw-push.js` does for the button (`test/editorPushWorker.test.ts`),
       tapped twice: the suite blocks service workers. */
    const endpoint = await endpointOf(page);
    const answers = await page.evaluate(
      async ({ endpoint, timer }) => {
        const more = async (run: string) =>
          (await (
            await fetch("/api/push/timer", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                endpoint,
                timer: timer.timer,
                url: timer.url,
                label: timer.label,
                keepRinging: true,
                run,
                from: timer.run,
                was: [],
                remainingMs: 5 * 60_000,
              }),
            })
          ).json()) as { scheduled: boolean; run?: string };
        const next = Date.now() + 5 * 60_000;
        const first = await more(String(next));
        const second = await more(String(next + 1000));
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent("message", {
            data: {
              type: "timer-heard",
              timer: timer.timer,
              url: timer.url,
              run: timer.run,
              gone: false,
              next: first.run,
            },
          }),
        );
        return [first, second];
      },
      { endpoint, timer: before },
    );
    expect(answers[0].scheduled).toBe(true);
    expect(answers[1]).toEqual(answers[0]);
    const { timers } = await pushState(request);
    expect(timers).toHaveLength(1);
    expect(timers[0].run).toBe(answers[0].run);
    await expect(page.getByTestId("timer-tray").getByRole("timer")).toHaveText(
      /^(5:00|4:\d\d)$/,
    );

    /* The page's own cancel names the new run, and takes it back. */
    await page
      .getByTestId("timer-tray")
      .getByRole("button", { name: "Cancel Step 1 · 30 minutes" })
      .click();
    await expect
      .poll(async () => (await pushState(request)).timers)
      .toHaveLength(0);
  });

  test("the editor out of reach: the tray says to keep the app open, until it has the timer", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    await page.route("**/api/push/timer", (route) => route.abort());
    await page.goto(`/recipe/${SLUG}`);
    const timer = page.getByRole("button", {
      name: /^Start timer: 30 minutes/,
    });
    await expectHydrated(timer);
    await timer.click();
    const lost = page.getByTestId("timer-lost");
    await expect(lost).toHaveText(
      "Keep the app open to hear Step 1 · 30 minutes: the editor couldn’t set its alert.",
    );
    expect((await pushState(request)).timers).toEqual([]);

    await page.unroute("**/api/push/timer");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(lost).toHaveCount(0);
    await expect(page.getByTestId("timer-tray").getByRole("timer")).toHaveText(
      /^29:\d\d$|^30:00$/,
    );
    expect((await pushState(request)).timers).toHaveLength(1);
  });

  test("Eat at on a plan: each step's start is this device's to say, and an answer moves the plan", async ({
    page,
    request,
    createApiToken,
  }) => {
    const created = await request.post("/api/groups", {
      headers: { authorization: `Bearer ${await createApiToken()}` },
      data: { name: "Pie Night", slug: "pie-night", items: [SLUG] },
    });
    expect(created.status()).toBe(201);
    await turnedOn(page);
    await page.goto("/group/pie-night?mode=cook");
    const field = page
      .getByTestId("dinner-clock")
      .getByLabel("Eat at", { exact: true });
    await expectHydrated(field);
    const clock = (add: number) =>
      page.evaluate((minutes) => {
        const date = new Date(Date.now() + minutes * 60_000);
        return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
      }, add);
    const time = await clock(180);
    await field.fill(time);
    const line = page.getByTestId("dinner-alerts");
    await expect(line).toContainText(
      "This device tells you when to start each step.",
    );
    const [dinner] = (await pushState(request)).dinners;
    expect(dinner).toMatchObject({
      device: deviceIdOf(await endpointOf(page)),
      about: "pie-night",
      url: "/group/pie-night?mode=cook",
      dishes: [{ name: NAME }],
    });
    await expectNoViolations(page, { include: ["[data-testid=dinner-clock]"] });

    /* "10 min late", as the service worker sends it and tells the page. */
    await page.evaluate(
      async ({ endpoint, about, eat, key }) => {
        const response = await fetch("/api/push/dinner", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint, about, eat, did: "late", key }),
        });
        const { dinner } = (await response.json()) as { dinner: unknown };
        navigator.serviceWorker.dispatchEvent(
          new MessageEvent("message", {
            data: { type: "dinner-heard", dinner },
          }),
        );
      },
      {
        endpoint: await endpointOf(page),
        about: dinner.about,
        eat: dinner.eat,
        key: `${dinner.dishes[0].key}/1`,
      },
    );
    await expect(field).not.toHaveValue(time);
    await expect
      .poll(async () => (await pushState(request)).dinners[0]?.eat)
      .toBe(dinner.eat + 10 * 60_000);

    await line.getByRole("button", { name: "Don’t" }).click();
    await expect(line).toHaveText("Alert me when to start each step");
    await expect
      .poll(async () => (await pushState(request)).dinners)
      .toEqual([]);
  });

  test("Timers off on this device: a timer schedules nothing", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    await page.getByRole("checkbox", { name: "Timers" }).click();
    await expect
      .poll(async () => (await pushState(request)).devices[0]?.kinds.timers)
      .toBe(false);
    await page.goto(`/recipe/${SLUG}`);
    const timer = page.getByRole("button", {
      name: /^Start timer: 30 minutes/,
    });
    await expectHydrated(timer);
    const answered = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/push/timer") &&
        response.request().method() === "POST",
    );
    await timer.click();
    expect(await (await answered).json()).toEqual({
      scheduled: false,
      reason: "timers-off",
    });
    expect((await pushState(request)).timers).toEqual([]);
  });

  test("a device the push service says is gone is dropped", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    const id = deviceIdOf(await endpointOf(page));
    await pushState(request, `?fail=${id}&status=410`);
    await page.getByRole("button", { name: "Send a test" }).click();
    await expect(page.getByTestId("push-status")).toContainText(
      "subscription is gone",
    );
    await expect(page.getByTestId("push-device")).toHaveAttribute(
      "data-state",
      "off",
    );
    expect((await pushState(request)).devices).toEqual([]);
    expect(await endpointOf(page)).toBe("");
  });

  test("new keys on the editor: the next visit makes the subscription again", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    await page.getByRole("checkbox", { name: "Curator" }).click();
    await expect
      .poll(async () => (await pushState(request)).devices[0]?.kinds.curator)
      .toBe(false);
    const before = await endpointOf(page);
    /* The editor's VAPID keys replaced (a new pair, as `--replace` makes). */
    await pushState(request, "?on=1");
    await page.reload();
    await expect(page.getByTestId("push-device")).toHaveAttribute(
      "data-state",
      "on",
    );
    await expect.poll(() => endpointOf(page)).not.toBe(before);
    const after = await endpointOf(page);
    const { devices } = await pushState(request);
    /* One device, the new subscription, its switches kept. */
    expect(devices).toEqual([
      {
        id: deviceIdOf(after),
        user: "admin@nextmail.com",
        kinds: { timers: true, imports: true, curator: false },
      },
    ]);
  });

  test("removed from another device: the next visit shows Off, never adds it back", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    const id = deviceIdOf(await endpointOf(page));
    /* Another device's Remove, as the API does it. */
    const removed = await page.evaluate(
      async (deviceId) =>
        (
          await fetch("/api/push/subscription", {
            method: "DELETE",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: deviceId }),
          })
        ).status,
      id,
    );
    expect(removed).toBe(200);
    await page.reload();
    await expect(page.getByTestId("push-device")).toHaveAttribute(
      "data-state",
      "off",
    );
    await expect(page.getByTestId("push-status")).toContainText(
      "turned off for this device elsewhere",
    );
    expect((await pushState(request)).devices).toEqual([]);
    expect(await endpointOf(page)).toBe("");
  });

  test("signing out forgets this device, on the server too", async ({
    page,
    request,
  }) => {
    await turnedOn(page);
    expect((await pushState(request)).devices).toHaveLength(1);
    /* The page's own DELETE never arrives: the sign-out drops it anyway. */
    await page.route("**/api/push/subscription", (route) =>
      route.request().method() === "DELETE" ? route.abort() : route.continue(),
    );
    const signOut = page
      .getByRole("contentinfo")
      .getByRole("button", { name: "Sign Out", exact: true });
    await expectHydrated(signOut);
    await signOut.click();
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("button", { name: "Sign In", exact: true }),
    ).toBeVisible();
    expect((await pushState(request)).devices).toEqual([]);
    expect(await endpointOf(page)).toBe("");
  });

  test("permission blocked: says so, and nothing is asked on load", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (
        window as unknown as { __recipePushTest: { permission: string } }
      ).__recipePushTest.permission = "denied";
    });
    await page.goto(`/recipe/${SLUG}`);
    await signIn(page);
    await page.goto("/settings/notifications");
    await expect(page.getByTestId("push-device")).toHaveAttribute(
      "data-state",
      "denied",
    );
    await expect(
      page.getByRole("button", { name: "Turn on notifications" }),
    ).toHaveCount(0);

    /* Allowed in the browser's settings, and back to the page: no reload. */
    await page.evaluate(() => {
      (
        window as unknown as { __recipePushTest: { permission: string } }
      ).__recipePushTest.permission = "default";
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(
      page.getByRole("button", { name: "Turn on notifications" }),
    ).toBeVisible();
  });

  test("without keys there is no Notifications page or nav item", async ({
    page,
    request,
  }) => {
    await pushState(request, "?off=1");
    await page.goto(`/recipe/${SLUG}`);
    await signIn(page);
    await page.goto("/settings/my-days");
    const sidebar = page.getByRole("complementary", { name: "Settings" });
    await expect(sidebar.getByRole("link", { name: "My days" })).toBeVisible();
    await expect(
      sidebar.getByRole("link", { name: "Notifications" }),
    ).toHaveCount(0);
    const response = await page.goto("/settings/notifications");
    expect(response?.status()).toBe(404);
    const api = await request.put("/api/push/subscription", {
      data: { subscription: {} },
    });
    expect(api.status()).toBe(404);
  });
});
