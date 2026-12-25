import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import {
  fillSignInForm,
  openPalette,
  palette,
  paletteInput,
  searchFor,
  signIn,
} from "../support/helpers";

/*
 * 64b (69b): the editor's service worker (`public/sw.js`). Online, every
 * page is the editor's own, fresh; offline, `/`, `/bookmarks`,
 * `/recipe/<slug>`, `/shopping` and `/search` (71a) are the copies kept when
 * last seen, a recipe, plan or tag with none is drawn from the library
 * (72a, `/away`: `pwa-away.spec.ts`) and every other page is the offline
 * page — after a soft navigation too. A new
 * build offers "New version — Reload", and signing out clears what was kept.
 *
 * The suite blocks service workers (`playwright.config.ts`); this file
 * allows them. A worker registers only in a production build, on loopback
 * because the test server runs under TEST_MODE, so `next dev` skips it.
 * Each test has a context of its own: a fresh browser profile, no worker.
 */
test.use({ serviceWorkers: "allow" });
test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "The service worker registers in a production build only (64b).",
);

const PAGES = "pages-v1";

/** The worker controls `page`: installed, shell kept, claimed. */
async function waitForWorker(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", () =>
          resolve(),
        ),
      );
    }
    return reg.active?.scriptURL ?? "";
  });
}

/** The build of the worker controlling `page`, or "" when none does. */
async function controllerBuild(page: Page): Promise<string> {
  return page.evaluate(() => {
    const url = navigator.serviceWorker.controller?.scriptURL;
    return url ? (new URL(url).searchParams.get("build") ?? "") : "";
  });
}

/** The kept copy of `path` in cache `name`, as text, or null. */
async function cached(
  page: Page,
  name: string,
  path: string,
): Promise<string | null> {
  return page.evaluate(
    async ([cacheName, url]) => {
      if (!(await caches.has(cacheName))) return null;
      const hit = await (await caches.open(cacheName)).match(url);
      return hit ? hit.text() : null;
    },
    [name, path] as const,
  );
}

async function expectKept(page: Page, path: string, text?: string) {
  await expect
    .poll(
      async () => {
        const copy = await cached(page, PAGES, path);
        return copy !== null && (!text || copy.includes(text));
      },
      { timeout: 15_000, message: `${path} kept` },
    )
    .toBe(true);
}

/** Signed in, on `/shopping`, under the worker. */
async function signedInOnShopping(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeVisible();
  await waitForWorker(page);
  /* The new session's purge is done: it drops any keep begun before it. */
  await expect.poll(() => sessionMarker(page)).toMatch(/^owner:[0-9a-f]+$/);
}

const offlinePage = (page: Page) => page.getByTestId("offline-page");

/** The session the page recorded (`recipe-sw-session`). */
const sessionMarker = (page: Page) =>
  page.evaluate(() => localStorage.getItem("recipe-sw-session"));

test.describe("The editor's service worker (64b)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("shopping");
  });

  test.afterEach(async ({ request }) => {
    /* Back to this server's own build (`/settings/test-build`). */
    await request.get("/settings/test-build");
  });

  test("registers this build's worker, keeping the offline page", async ({
    page,
    request,
  }) => {
    await page.goto("/bookmarks");
    const script = await waitForWorker(page);
    const { build } = await (await request.get("/api/version")).json();
    expect(build).toBeTruthy();
    expect(script).toContain(`/sw.js?build=${encodeURIComponent(build)}`);
    await expect
      .poll(() => cached(page, `shell-${build}`, "/offline"))
      .toContain("offline-page");
  });

  test("online, every page is fresh; offline, the four kept pages and the offline page", async ({
    page,
    context,
  }) => {
    await signedInOnShopping(page);
    /* Kept on a full load, the list as it is now. */
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Shopping list" }),
    ).toBeVisible();
    await expectKept(page, "/shopping");
    expect(await cached(page, PAGES, "/shopping")).not.toContain("saffron");

    /* The list changes on the server: online, the page is the server's,
     * never the copy kept a moment ago. */
    const added = await page.request.post("/api/shopping", {
      data: { items: ["saffron threads"] },
    });
    expect(added.ok()).toBe(true);
    await page.reload();
    await expect(page.getByText("saffron threads")).toBeVisible();
    await expectKept(page, "/shopping", "saffron threads");

    for (const path of ["/", "/bookmarks", "/recipe/onion-soup", "/groups"]) {
      await page.goto(path);
    }
    await expectKept(page, "/");
    await expectKept(page, "/bookmarks");
    await expectKept(page, "/recipe/onion-soup");
    /* Visited, but not one of the four. */
    expect(await cached(page, PAGES, "/groups")).toBeNull();

    await context.setOffline(true);
    try {
      await page.goto("/shopping");
      await expect(page.getByText("saffron threads")).toBeVisible();
      /* A kept copy says so. */
      await expect(page.getByTestId("kept-copy")).toContainText(
        "Saved copy from",
      );
      await page.goto("/bookmarks");
      /* `PageHeading` is an h2 on /bookmarks. */
      await expect(
        page.getByRole("main").getByRole("heading", { name: "Saved" }),
      ).toBeVisible();
      await page.goto("/");
      await expect(page.getByRole("contentinfo")).toBeVisible();
      await expect(offlinePage(page)).toHaveCount(0);
      await page.goto("/recipe/onion-soup");
      await expect(
        page.getByRole("heading", { level: 1, name: "Onion Soup" }),
      ).toBeVisible();

      /* Every other page: the offline page, not the browser's error. */
      for (const path of ["/make", "/recipe/onion-soup/edit", "/settings"]) {
        await page.goto(path);
        await expect(offlinePage(page), path).toBeVisible();
      }

      /*
       * A soft navigation offline: Next's RSC fetch fails (the worker never
       * answers one), so Next loads the page in full — a navigation the
       * worker answers. From a kept recipe to Make: the offline page.
       */
      await page.goto("/recipe/onion-soup");
      const make = page.locator('header a[href="/make"]').first();
      await expectHydrated(make);
      await make.click();
      await expect(offlinePage(page)).toBeVisible();
      await expect(page).toHaveURL(/\/make$/);
      /* And from the offline page's own links to a kept page. */
      await page
        .getByTestId("offline-page")
        .getByRole("link", { name: "Shopping list" })
        .click();
      await expect(page.getByText("saffron threads")).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test("71a: search works offline on a device that never searched", async ({
    page,
    context,
  }) => {
    await signedInOnShopping(page);
    await page.reload();
    /* A few seconds after the load the worker has the rest by itself. */
    for (const path of [
      "/search/all",
      "/search/ingredients",
      "/search/terms",
    ]) {
      await expect
        .poll(() => cached(page, "search-v1", path), {
          timeout: 20_000,
          message: `${path} kept`,
        })
        .not.toBeNull();
    }
    await expectKept(page, "/search");
    /* The steps and notes only once someone searches them. */
    expect(await cached(page, "search-v1", "/search/text")).toBeNull();

    await context.setOffline(true);
    try {
      /* An address with words: the page's one copy, and those words. */
      await page.goto("/search?q=beef");
      const main = page.getByRole("main");
      await expect(main.getByTestId("search-ticker")).toHaveText(/^1 result/i);
      await expect(
        main.getByRole("heading", { name: "Onion Soup" }),
      ).toBeVisible();
      await expect(page.getByTestId("kept-copy")).toContainText(
        "Saved copy from",
      );
      /* Typing goes on searching, and what needs the editor is away. */
      await searchFor(page, "potatoes");
      await expect(
        main.getByRole("heading", { name: "Spanish Omelette" }),
      ).toBeVisible();
      /* A typo is read as offline as the rest of it. */
      await searchFor(page, "omlette");
      await expect(main.getByTestId("search-correction")).toContainText(
        "Showing omelette.",
      );
      await expect(
        main.getByRole("heading", { name: "Spanish Omelette" }),
      ).toBeVisible();
      await expect(page.getByTestId("kept-copy")).toBeVisible();
      await expect(page.getByTestId("search-select-toggle")).toHaveCount(0);

      /* And ⌘K, never opened on this device: its code came with the worker. */
      await page.goto("/");
      await expectHydrated(
        page.getByRole("banner").getByRole("button", { name: "Search" }),
      );
      await openPalette(page);
      await paletteInput(page).fill("potatoes");
      await expect(
        palette(page).getByRole("option", { name: /Spanish Omelette/ }),
      ).toBeVisible({ timeout: 20_000 });
    } finally {
      await context.setOffline(false);
    }
  });

  test("a kept page reached by a link is kept, and loads offline", async ({
    page,
    context,
  }) => {
    await page.goto("/groups");
    await waitForWorker(page);
    await signIn(page);
    /* The purge for the new session is done (it would drop a keep begun
     * before it). */
    await expect.poll(() => sessionMarker(page)).toMatch(/^owner:[0-9a-f]+$/);
    expect(await cached(page, PAGES, "/shopping")).toBeNull();

    const shopping = page.getByRole("link", { name: "Shopping", exact: true });
    await expectHydrated(shopping.first());
    await shopping.first().click();
    await expect(
      page.getByRole("heading", { name: "Shopping list" }),
    ).toBeVisible();
    await expectKept(page, "/shopping");

    await context.setOffline(true);
    try {
      await page.goto("/shopping");
      await expect(
        page.getByRole("heading", { name: "Shopping list" }),
      ).toBeVisible();
      await expect(page.getByTestId("kept-copy")).toContainText(
        "Saved copy from",
      );
    } finally {
      await context.setOffline(false);
    }
    /* Online again: the network's page, no notice. */
    await page.goto("/shopping");
    await expect(
      page.getByRole("heading", { name: "Shopping list" }),
    ).toBeVisible();
    await expect(page.getByTestId("kept-copy")).toHaveCount(0);
  });

  test("a new build offers New version, and Reload brings its worker", async ({
    page,
    request,
  }) => {
    /* `/bookmarks`, a quiet page: Chromium hands over to a waiting worker
     * only once the old one is idle (67b's T1). */
    await page.goto("/bookmarks");
    await waitForWorker(page);
    const first = await controllerBuild(page);
    expect(first).toBeTruthy();
    await expect(page.getByTestId("app-update")).toHaveCount(0);

    /* "Deploy" another build: `/api/version` names it from now on. */
    const next = `test-next ${Date.now()}`;
    expect(
      (
        await request.get(
          `/settings/test-build?build=${encodeURIComponent(next)}`,
        )
      ).ok(),
    ).toBe(true);
    /* The device comes back online: the page asks the editor. */
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const prompt = page.getByTestId("app-update");
    await expect(prompt).toBeVisible({ timeout: 30_000 });
    await expect(prompt).toContainText("New version");

    await Promise.all([
      page.waitForEvent("load"),
      prompt.getByRole("button", { name: "Reload" }).click(),
    ]);
    await waitForWorker(page);
    await expect.poll(() => controllerBuild(page)).toBe(next);
    await expect(page.getByTestId("app-update")).toHaveCount(0);
    /* The old build's shell went with its worker. */
    const shells = await page.evaluate(async () =>
      (await caches.keys()).filter((name) => name.startsWith("shell-")),
    );
    expect(shells).toEqual([`shell-${next}`]);
  });

  test("signing out clears what was kept", async ({ page, context }) => {
    await signedInOnShopping(page);
    await page.goto("/shopping");
    await expectKept(page, "/shopping");
    await page.goto("/recipe/onion-soup");
    await expectKept(page, "/recipe/onion-soup");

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

    /* The worker confirmed the purge before the page recorded "guest". */
    await expect.poll(() => sessionMarker(page)).toBe("guest");
    expect([
      await cached(page, PAGES, "/recipe/onion-soup"),
      await cached(page, PAGES, "/shopping"),
    ]).toEqual([null, null]);
    /* The worker fetched its shell again, signed out. */
    const build = await controllerBuild(page);
    await expect
      .poll(() => cached(page, `shell-${build}`, "/offline"))
      .toContain("offline-page");

    await context.setOffline(true);
    try {
      await page.goto("/recipe/onion-soup");
      await expect(offlinePage(page)).toBeVisible();
      await page.goto("/shopping");
      await expect(offlinePage(page)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });
});
