import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 70a: the app shell spike (`/test-shell`, TEST_MODE only;
 * `src/pwa/shellSpike/`). Each test proves one of the four risky parts in
 * Chromium. Playwright's pages are browser tabs, so `app=1` tells the
 * spike to act as the installed app's window; what only an installed app
 * window shows (a modified click opening a second app window, a launch)
 * was measured by hand in a fresh, throwaway profile and is in
 * `agent-epic-70.md`, 70a.
 */

type Snapshot = {
  role: string;
  app: boolean;
  key: string | null;
  url: string;
  next: { na: boolean; tree: boolean };
  marks: { historyState: string | null; navigationState: string | null };
  stack: {
    entries: {
      key: string;
      url: string;
      scrollY?: number;
      state?: { note?: string };
    }[];
    index: number;
  };
  entries: string[];
  tabs: { id: string; url: string; background: boolean }[];
  active: string;
  opened: { url: string; background: boolean; how: string }[];
  handoffs: string[];
  resumedFrom: string | null;
};

/**
 * `navigation.traverseTo(key)`, run in the page by `page.evaluate` (so it
 * names nothing outside itself; TS 5.9's DOM lib lacks the API).
 */
function traverseTo(key: string): Promise<unknown> {
  const nav = (
    window as unknown as {
      navigation: { traverseTo(k: string): { finished: Promise<unknown> } };
    }
  ).navigation;
  return nav.traverseTo(key).finished;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return JSON.parse(
    (await page.getByTestId("shell-status").textContent()) ?? "{}",
  ) as Snapshot;
}

/** Opens a spike page and waits for the page and the shell to be live. */
async function openSpike(page: Page, path: string) {
  await page.goto(path);
  await expectHydrated(page.getByTestId("shell-note"));
  await expect.poll(async () => (await snapshot(page)).key).toBeTruthy();
}

/** The heading's page, once Next has rendered it. */
async function onPage(page: Page, name: string, url: RegExp) {
  await expect(page).toHaveURL(url);
  await expect(page.getByTestId("shell-page")).toHaveText(
    `Shell spike: page ${name}`,
  );
  await expectHydrated(page.getByTestId("shell-note"));
}

test.describe("70a: the app shell spike", () => {
  test("(a) in the app window, middle, ctrl and shift clicks become in-app tabs, never a window", async ({
    page,
    context,
  }) => {
    await openSpike(page, "/test-shell/a?spike=1&app=1");
    const opened: string[] = [];
    context.on("page", (p) => opened.push(p.url()));

    await page.getByTestId("link-b").click({ button: "middle" });
    await page.getByTestId("link-c").click({ modifiers: ["Control"] });
    await expect.poll(async () => (await snapshot(page)).tabs.length).toBe(3);
    /* Both behind: this page did not move. */
    await expect(page).toHaveURL(/\/test-shell\/a\?/);

    /* Shift opens in front: the shell switches to it. */
    await page.getByTestId("link-b").click({ modifiers: ["Shift"] });
    await onPage(page, "b", /\/test-shell\/b$/);
    /* A `_blank` in-app link too. */
    await page.getByTestId("link-blank").click();
    await onPage(page, "c", /\/test-shell\/c$/);

    const snap = await snapshot(page);
    expect(snap.opened.map((o) => [o.how, o.background])).toEqual([
      ["middle", true],
      ["ctrl", true],
      ["shift", false],
      ["blank", false],
    ]);
    expect(snap.tabs.map((t) => t.url)).toEqual([
      "/test-shell/a?spike=1&app=1",
      "/test-shell/b",
      "/test-shell/c",
      "/test-shell/b",
      "/test-shell/c",
    ]);
    await page.waitForTimeout(300);
    expect(opened).toEqual([]);
  });

  test("(a) in a browser tab nothing changes: a ctrl-click opens the browser's own tab", async ({
    page,
    context,
  }) => {
    await openSpike(page, "/test-shell/a?spike=1&app=0");
    const popup = context.waitForEvent("page");
    await page.getByTestId("link-b").click({ modifiers: ["Control"] });
    const tab = await popup;
    await expect(tab).toHaveURL(/\/test-shell\/b$/);
    expect((await snapshot(page)).opened).toEqual([]);
    await tab.close();
  });

  test("(b) a second app window hands its page to the first and closes itself", async ({
    page,
    context,
  }) => {
    await openSpike(page, "/test-shell/a?spike=1&app=1");
    await expect.poll(async () => (await snapshot(page)).role).toBe("primary");

    /*
     * The second window as a click would open it: no opener, one history
     * entry. (A page Playwright makes itself, `context.newPage()`, is a
     * DevTools target that ignores `window.close()`.)
     */
    const opened = context.waitForEvent("page");
    await page.evaluate(() => {
      window.open("/test-shell/c?spike=1&app=1", "_blank", "noopener");
    });
    const second = await opened;
    await expect.poll(() => second.isClosed()).toBe(true);

    await onPage(page, "c", /\/test-shell\/c\?spike=1&app=1$/);
    const snap = await snapshot(page);
    expect(snap.handoffs).toEqual([
      expect.stringMatching(/\/test-shell\/c\?spike=1&app=1$/),
    ]);
    expect(snap.tabs.at(-1)?.url).toBe("/test-shell/c?spike=1&app=1");

    /* 70b's explicit window never hands off: it stays, with its own tabs. */
    const explicit = await context.newPage();
    await openSpike(explicit, "/test-shell/b?spike=1&app=1&window=explicit");
    await expect
      .poll(async () => (await snapshot(explicit)).role)
      .toBe("explicit");
    expect(explicit.isClosed()).toBe(false);
    expect((await snapshot(page)).handoffs).toHaveLength(1);
  });

  test("(c) the shell's per-entry keys and state live beside Next's history", async ({
    page,
  }) => {
    await openSpike(page, "/test-shell/a?spike=1&app=1");
    const keyA = (await snapshot(page)).key;
    await page.getByTestId("shell-note").fill("on a");
    await page.evaluate(() => window.scrollTo(0, 1200));

    await page.getByTestId("link-b").click();
    await onPage(page, "b", /\/test-shell\/b$/);
    /* A new entry starts with an empty note and at the top. */
    await expect(page.getByTestId("shell-note")).toHaveValue("");
    const afterPush = await snapshot(page);
    const keyB = afterPush.key;
    expect(keyB).not.toBe(keyA);
    expect(afterPush.next).toEqual({ na: true, tree: true });
    /* Both marks land on a pushed entry. */
    await expect
      .poll(async () => (await snapshot(page)).marks)
      .toEqual({ historyState: `h-${keyB}`, navigationState: `n-${keyB}` });
    await page.getByTestId("shell-note").fill("on b");

    /* router.replace: the same entry, the same key. */
    await page.getByTestId("replace-q").click();
    await onPage(page, "b", /\/test-shell\/b\?q=1$/);
    const afterReplace = await snapshot(page);
    expect(afterReplace.key).toBe(keyB);
    expect(afterReplace.next).toEqual({ na: true, tree: true });
    /* Next's replace writes a fresh history.state (no
     * preserveCustomHistoryState), so a mark kept there is lost; and any
     * history.replaceState resets the Navigation API's entry state too
     * (measured, 70a). Only the key survives: the shell keeps a page's
     * state by key, in its own store. */
    expect(afterReplace.marks).toEqual({
      historyState: null,
      navigationState: null,
    });
    /* The note is the shell's, by key: still there. */
    await expect(page.getByTestId("shell-note")).toHaveValue("on b");

    /* router.refresh keeps a custom history.state (preserveCustomHistoryState). */
    await page.getByTestId("refresh").click();
    await page.waitForTimeout(500);
    expect((await snapshot(page)).key).toBe(keyB);

    await page.getByTestId("link-c").click();
    await onPage(page, "c", /\/test-shell\/c$/);
    const keyC = (await snapshot(page)).key;

    /* Back: Next renders b?q=1, the key comes back, and so does its note. */
    await page.goBack();
    await onPage(page, "b", /\/test-shell\/b\?q=1$/);
    expect((await snapshot(page)).key).toBe(keyB);
    await expect(page.getByTestId("shell-note")).toHaveValue("on b");

    /* Back again: a, its note and its scroll. */
    await page.goBack();
    await onPage(page, "a", /\/test-shell\/a\?spike=1&app=1$/);
    const atA = await snapshot(page);
    expect(atA.key).toBe(keyA);
    await expect(page.getByTestId("shell-note")).toHaveValue("on a");
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(1100);
    expect(atA.stack.index).toBe(0);
    expect(atA.stack.entries.map((e) => e.key)).toEqual([keyA, keyB, keyC]);
    /* The shell's stack is the browser's list of entries. */
    expect(atA.entries.slice(-3)).toEqual([keyA, keyB, keyC]);

    /* Forward, and a jump by key (a tab's own back button in 70e). */
    await page.goForward();
    await onPage(page, "b", /\/test-shell\/b\?q=1$/);
    await page.evaluate(traverseTo, keyC as string);
    await onPage(page, "c", /\/test-shell\/c$/);
    await page.evaluate(traverseTo, keyA as string);
    await onPage(page, "a", /\/test-shell\/a\?spike=1&app=1$/);
    await expect(page.getByTestId("shell-note")).toHaveValue("on a");
    expect((await snapshot(page)).next).toEqual({ na: true, tree: true });
  });

  test("(d) the session is saved as the window closes and resumed on launch", async ({
    page,
    context,
  }) => {
    await openSpike(page, "/test-shell/a?spike=1&app=1");
    await page.getByTestId("link-b").click();
    await onPage(page, "b", /\/test-shell\/b$/);
    await page.getByTestId("shell-note").fill("resume me");
    await page.evaluate(() => window.scrollTo(0, 800));
    await page.getByTestId("link-c").click({ modifiers: ["Control"] });
    await expect.poll(async () => (await snapshot(page)).tabs.length).toBe(2);

    /* As the close button does: unload handlers run. */
    await page.close({ runBeforeUnload: true });

    const next = await context.newPage();
    /* The start URL with `launch=1`, as the icon would open it. */
    await next.goto("/test-shell?spike=1&app=1&launch=1");
    await onPage(next, "b", /\/test-shell\/b$/);
    await expect(next.getByTestId("shell-note")).toHaveValue("resume me");
    await expect
      .poll(() => next.evaluate(() => window.scrollY))
      .toBeGreaterThan(700);
    const snap = await snapshot(next);
    /* Chromium fires pagehide, then visibilitychange; either wrote last. */
    expect(snap.resumedFrom).toMatch(/^(pagehide|hidden) \/test-shell\/b$/);
    expect(snap.tabs.map((t) => [t.url, t.background])).toEqual([
      ["/test-shell/b", false],
      ["/test-shell/c", true],
    ]);
  });

  test("the spike route is a 404 for anything but its three pages", async ({
    request,
  }) => {
    expect((await request.get("/test-shell/d")).status()).toBe(404);
    expect((await request.get("/test-shell/a/b")).status()).toBe(404);
  });
});

/*
 * 70a item (e): can one App Router app render other routes as views? e1
 * parallel routes (`/test-views`), e2 a route's RSC payload or a server
 * function's element, e3 a loader plus a client view taking its route
 * from the view (`/test-shell/views`). Results in `agent-epic-70.md`.
 */
test.describe("70a (e): views in one app", () => {
  test("(e1) a parallel-route slot keeps its page on a soft navigation, but a reload loses it", async ({
    page,
  }) => {
    await page.goto("/test-views/m/a");
    await expectHydrated(page.getByTestId("slot-main-note"));
    await expect(page.getByTestId("side-default")).toBeVisible();
    await page.getByTestId("slot-main-note").fill("kept?");

    /* Soft navigation into the side slot's URL space. */
    await page.getByTestId("main-to-s-x").click();
    await expect(page.getByTestId("slot-side-name")).toHaveText("side: x");
    await expect(page).toHaveURL(/\/test-views\/s\/x$/);
    /* Main stayed mounted on its own page… */
    await expect(page.getByTestId("slot-main-name")).toHaveText("main: a");
    await expect(page.getByTestId("slot-main-note")).toHaveValue("kept?");
    /* …but what it reads as its route is the window's: the other view's. */
    await expect(page.getByTestId("slot-main-pathname")).toHaveText(
      "/test-views/s/x",
    );

    /* A reload has one URL to go on: main falls back to default.tsx. */
    await page.reload();
    await expect(page.getByTestId("main-default")).toBeVisible();
    await expect(page.getByTestId("slot-side-name")).toHaveText("side: x");
  });

  test("(e2) a route's RSC payload is Next's own wire format", async ({
    request,
  }) => {
    const response = await request.get("/test-shell/b", {
      headers: { RSC: "1" },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/x-component");
    const body = await response.text();
    /* Not HTML: Flight rows that only Next's router knows how to unpack. */
    expect(body.startsWith("<!DOCTYPE")).toBe(false);
    expect(body).toMatch(/^[0-9a-f]+:/m);
  });

  test("(e3) N views, each with its route in shell state; the focused one mirrored to the URL", async ({
    page,
  }) => {
    await page.goto("/test-shell/views");
    const v1 = page.getByTestId("view-v1");
    const v2 = page.getByTestId("view-v2");
    const v3 = page.getByTestId("view-v3");
    await expectHydrated(v1.getByTestId("note-v1"));
    await expect(v1.getByTestId("data-view")).toContainText("View page a");
    await expect(v2.getByTestId("data-view")).toContainText("View page b");
    /* (e2 by a public API) a server function's element, client links in it. */
    await expect(v3.getByTestId("server-view")).toContainText(
      "Server-rendered page c",
    );

    await v1.getByTestId("note-v1").fill("keep me");
    /* A link in v2 moves v2 only; the page itself never navigates. */
    await v2.getByTestId("view-link-d").click();
    await expect(v2).toHaveAttribute("data-route", "/test-shell/d");
    await expect(v2.getByTestId("data-view")).toContainText("View page d");
    await expect(v1).toHaveAttribute("data-route", "/test-shell/a");
    await expect(v1.getByTestId("note-v1")).toHaveValue("keep me");
    await expect(
      page.getByRole("heading", { name: "Shell spike: views" }),
    ).toBeVisible();
    /* The focused view's route is the address bar's… */
    await expect(page).toHaveURL(/\/test-shell\/d$/);
    /* …and a page reading usePathname in another view would see it. */
    await expect(v1.getByTestId("window-pathname")).toHaveText("/test-shell/d");

    /* The server-rendered view's own links move it alone. */
    await v3.getByTestId("view-link-a").click();
    await expect(v3).toHaveAttribute("data-route", "/test-shell/a");
    await expect(v3.getByTestId("server-view")).toContainText(
      "Server-rendered page a",
    );

    /* Focus moves the address bar to that view's route. */
    await v2.getByTestId("focus-v2").click();
    await expect(page).toHaveURL(/\/test-shell\/d$/);
    await v1.getByTestId("focus-v1").click();
    await expect(page).toHaveURL(/\/test-shell\/a$/);

    /* N, not two. */
    await page.getByTestId("add-view").click();
    await expect(page.getByTestId("view-v4")).toHaveAttribute(
      "data-route",
      "/test-shell/d",
    );
    await expect(
      page.getByTestId("view-v4").getByTestId("data-view"),
    ).toContainText("View page d");

    /* Views talk: v1's unsaved draft previews live in v2, and v1 adds to
     * v2's basket without either moving. */
    await v1.getByTestId("note-v1").fill("2 cups flour");
    await expect(v2.getByTestId("draft-preview")).toHaveText("2 cups flour");
    await v1.getByTestId("send-v1").click();
    await expect(v2.getByTestId("basket")).toHaveText("View page a");
    await expect(v1).toHaveAttribute("data-route", "/test-shell/a");
    await expect(v2).toHaveAttribute("data-route", "/test-shell/d");

    /* A reload is one page at the mirrored URL: the phone's single view.
     * Bringing the layout back is the session record's job (70c). */
    await page.reload();
    await expect(page.getByTestId("shell-page")).toHaveText(
      "Shell spike: page a",
    );
  });
});

test.describe("70a (e): the recipe page, server first, then views from endpoints", () => {
  test("first paint is the page's server render; later views open from endpoints and a draft renders from memory", async ({
    page,
    resetData,
  }) => {
    await resetData("three-recipes-groups");
    /* The action below checks the session itself, as every action does. */
    await page.goto("/");
    await signIn(page);
    /* Hydration warnings and errors, for the doc: does anything on the real
     * page get in the way of a second copy? */
    const consoleProblems: string[] = [];
    page.on("console", (message) => {
      if (["error", "warning"].includes(message.type())) {
        consoleProblems.push(`${message.type()}: ${message.text()}`);
      }
    });
    page.on("pageerror", (error) =>
      consoleProblems.push(`pageerror: ${error.message}`),
    );
    await page.goto("/test-shell/recipe?slug=first-recipe");
    const first = page.getByTestId("recipe-view-first");
    await expect(first.getByRole("heading", { level: 1 })).toBeVisible();
    await expectHydrated(page.getByTestId("open-server"));

    await page.getByTestId("open-server").click();
    const second = page.getByTestId("recipe-view-second");
    await expect(second.getByRole("heading", { level: 1 })).toBeVisible();

    await page.getByTestId("open-json").click();
    await expect(page.getByTestId("json-view-name")).not.toBeEmpty();

    /* The draft renders as you type, with nothing sent anywhere. */
    await page.getByTestId("draft-name").fill("First recipe, edited");
    await expect(page.getByTestId("draft-view-name")).toHaveText(
      "First recipe, edited",
    );
    /* The server function can render it too, by sending it there. */
    await page.getByTestId("open-server-draft").click();
    await expect(
      page.getByTestId("server-draft-view").getByRole("heading", { level: 1 }),
    ).toHaveText("First recipe, edited");

    /* A real editor action, called from a view with no form: the plan view
     * refetches on the bus; the draft (client state) stays. */
    await page.getByTestId("open-plan").click();
    /* The plan view shows "…" until its endpoint answers. */
    await expect(page.getByTestId("plan-count")).toHaveText(/^\d+$/);
    const before = Number(await page.getByTestId("plan-count").textContent());
    expect(before).toBeGreaterThan(0);
    const renderedBefore = (
      JSON.parse(
        (await page.getByTestId("recipe-views-status").textContent()) ?? "{}",
      ) as { serverRenderedAt: number }
    ).serverRenderedAt;
    await page.getByTestId("add-to-plan").click();
    await expect(page.getByTestId("added")).toContainText("Added to");
    await expect(page.getByTestId("plan-count")).toHaveText(String(before + 1));
    await expect(page.getByTestId("plan-fetches")).toHaveText("2");
    await expect(page.getByTestId("draft-name")).toHaveValue(
      "First recipe, edited",
    );
    await expect
      .poll(async () => {
        const status = JSON.parse(
          (await page.getByTestId("recipe-views-status").textContent()) ?? "{}",
        ) as { timings: unknown[] };
        return status.timings.length;
      })
      .toBe(4);
    const status = (await page
      .getByTestId("recipe-views-status")
      .textContent())!;
    /* The numbers for the doc, in the report. */
    test
      .info()
      .annotations.push({ type: "70a-recipe-views", description: status });
    console.log(`70a recipe views: ${status}`);
    const renderedAfter = (JSON.parse(status) as { serverRenderedAt: number })
      .serverRenderedAt;
    console.log(
      `70a recipe views: the window's route rendered again after the action: ${renderedAfter !== renderedBefore}`,
    );
    console.log(`70a recipe views console: ${JSON.stringify(consoleProblems)}`);
  });
});

/** Waits up to `ms` for a locator to be visible; says whether it was. */
async function seen(locator: Locator, ms = 5000): Promise<boolean> {
  try {
    await locator.waitFor({ state: "visible", timeout: ms });
    return true;
  } catch {
    return false;
  }
}

test.describe("70a (c): Next's router after the shell writes the URL", () => {
  test("vercel/next.js#103384's shape: the shell mirrors a view's route, then something calls router.refresh()", async ({
    page,
  }) => {
    await page.goto("/test-shell/views");
    await expectHydrated(page.getByTestId("router-refresh"));
    const v2 = page.getByTestId("view-v2");
    /* A route Next has a page for: a 404 would hide a replaced page. */
    await v2.getByTestId("view-link-c").click();
    await expect(v2).toHaveAttribute("data-route", "/test-shell/c");
    await expect(page).toHaveURL(/\/test-shell\/c$/);

    await page.getByTestId("router-refresh").click();
    /* Next renders the URL it now has: page c, in place of the views? */
    const replaced = await seen(page.getByTestId("shell-page"));
    const outcome = {
      viewsPageReplaced: replaced,
      viewsStillShown: await page.getByTestId("views-spike").isVisible(),
      url: page.url(),
    };
    console.log(`70a router trap #103384: ${JSON.stringify(outcome)}`);
    test.info().annotations.push({
      type: "70a-103384",
      description: JSON.stringify(outcome),
    });
  });

  test("vercel/next.js#103461: pushState, router.refresh(), then Back", async ({
    page,
  }) => {
    await page.goto("/test-shell/views");
    await expectHydrated(page.getByTestId("push-a"));
    await page.getByTestId("push-a").click();
    await expect(page).toHaveURL(/\/test-shell\/a$/);
    const shallow = await seen(
      page.getByRole("heading", { name: "Shell spike: views" }),
      1000,
    );
    await page.getByTestId("router-refresh").click();
    const refreshedToA = await seen(
      page.getByTestId("shell-page").filter({ hasText: "page a" }),
    );
    await page.goBack();
    await expect(page).toHaveURL(/\/test-shell\/views$/);
    const backRendered = await seen(
      page.getByRole("heading", { name: "Shell spike: views" }),
      8000,
    );
    const outcome = { shallow, refreshedToA, backRendered };
    console.log(`70a router trap #103461: ${JSON.stringify(outcome)}`);
    test.info().annotations.push({
      type: "70a-103461",
      description: JSON.stringify(outcome),
    });
  });

  test("the way round both: the shell in a layout above the routes it mirrors", async ({
    page,
  }) => {
    await page.goto("/test-held/views");
    await expectHydrated(page.getByTestId("router-refresh"));
    const held = page.getByTestId("held-page");
    const v2 = page.getByTestId("view-v2");
    await expect(held).toHaveText("held page views");
    await page.getByTestId("note-v1").fill("kept");
    const viewsKept = async () => {
      await expect(v2).toBeVisible();
      await expect(v2).toHaveAttribute("data-route", "/test-shell/c");
      await expect(page.getByTestId("note-v1")).toHaveValue("kept");
    };

    /* #103384: mirror, then refresh. Next renders page c under the shell. */
    await v2.getByTestId("view-link-c").click();
    await expect(page).toHaveURL(/\/test-held\/c$/);
    await page.getByTestId("router-refresh").click();
    await expect(held).toHaveText("held page c");
    await viewsKept();

    /* #103461: push, refresh, Back. */
    await page.getByTestId("push-a").click();
    await expect(page).toHaveURL(/\/test-held\/a$/);
    await page.getByTestId("router-refresh").click();
    await expect(held).toHaveText("held page a");
    await viewsKept();
    await page.goBack();
    await expect(page).toHaveURL(/\/test-held\/c$/);
    const pageFollowedBack = await seen(
      held.filter({ hasText: "held page c" }),
      8000,
    );
    await viewsKept();
    const outcome = { viewsKept: true, pageFollowedBack };
    console.log(`70a router traps, held shell: ${JSON.stringify(outcome)}`);
    test.info().annotations.push({
      type: "70a-held-shell",
      description: JSON.stringify(outcome),
    });
  });
});

test.describe("70a (e): hidden views with <Activity>", () => {
  test("the memory and DOM of five hidden copies of the recipe page", async ({
    page,
    resetData,
  }) => {
    await resetData("three-recipes-groups");
    await page.goto("/test-shell/recipe?slug=first-recipe");
    await expectHydrated(page.getByTestId("hide-copies"));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const measure = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      const { metrics } = await cdp.send("Performance.getMetrics");
      const get = (name: string) =>
        metrics.find((metric) => metric.name === name)?.value ?? -1;
      return { heap: get("JSHeapUsedSize"), nodes: get("Nodes") };
    };
    const before = await measure();
    await page.getByTestId("hide-copies").click();
    await expect(page.getByTestId("hidden-count")).toHaveAttribute(
      "data-count",
      "5",
    );
    /* Hidden: in the DOM, not shown. */
    const hiddenH1 = page.getByTestId("hidden-count").locator("h1").first();
    await expect(hiddenH1).toBeAttached();
    await expect(hiddenH1).toBeHidden();
    const withHidden = await measure();
    await page.getByTestId("drop-copies").click();
    await expect(page.getByTestId("hidden-count")).toHaveAttribute(
      "data-count",
      "0",
    );
    const after = await measure();
    const outcome = {
      perHiddenView: {
        heapKB: Math.round((withHidden.heap - before.heap) / 5 / 1024),
        nodes: Math.round((withHidden.nodes - before.nodes) / 5),
      },
      before,
      withHidden,
      afterDrop: after,
    };
    console.log(`70a hidden views: ${JSON.stringify(outcome)}`);
    test.info().annotations.push({
      type: "70a-activity",
      description: JSON.stringify(outcome),
    });
  });
});
