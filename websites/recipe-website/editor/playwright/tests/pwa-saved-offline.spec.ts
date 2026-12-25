import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { signIn } from "../support/helpers";

/*
 * 64c (69c): saved recipes offline. Saving a recipe has the editor's worker
 * keep its page and its photo (`saved-v1`); offline it opens in full, its
 * write controls disabled with a reason; `/bookmarks` links only what was
 * kept; unsaving drops the copy.
 *
 * Like `pwa-offline.spec.ts`, this file allows service workers (the suite
 * blocks them), and runs against a production build only.
 */
test.use({ serviceWorkers: "allow" });
test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "The service worker registers in a production build only (64b).",
);

const SAVED = "saved-v1";
const PHOTO = "/image/uploads/recipe/salt-brine/";

async function waitForWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", () =>
          resolve(),
        ),
      );
    }
  });
}

/** The paths `saved-v1` holds, or [] when it doesn't exist. */
async function savedPaths(page: Page): Promise<string[]> {
  return page.evaluate(async (name) => {
    if (!(await caches.has(name))) return [];
    const keys = await (await caches.open(name)).keys();
    return keys.map((request) => new URL(request.url).pathname).sort();
  }, SAVED);
}

const sessionMarker = (page: Page) =>
  page.evaluate(() => localStorage.getItem("recipe-sw-session"));

/** Whether the recipe's photo on the page has loaded (from wherever). */
const photoLoaded = (page: Page) =>
  page.evaluate(() => {
    const img = document.querySelector<HTMLImageElement>(
      'img[alt="Photo of Salt Brine"]',
    );
    return Boolean(img && img.complete && img.naturalWidth > 0);
  });

test.describe("Saved recipes offline (64c)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("export-pwa");
  });

  test("a saved recipe opens offline with its photo; unsaving drops it", async ({
    page,
    context,
  }) => {
    /* Save, keep, offline, `/bookmarks`, online, unsave: a long walk. */
    test.setTimeout(120_000);
    /* The worker first, signed out (as `pwa-offline.spec.ts` does), then
     * the session it purges for. */
    await page.goto("/recipe/salt-brine");
    await waitForWorker(page);
    await signIn(page);
    await expect.poll(() => sessionMarker(page)).toMatch(/^owner:[0-9a-f]+$/);
    /* An owner's page: `SavedOffline` mounted. */
    await page.goto("/recipe/salt-brine");
    await expect(
      page.getByRole("heading", { level: 1, name: "Salt Brine" }),
    ).toBeVisible();

    const save = page.getByTitle("Bookmark", { exact: true }).first();
    await expectHydrated(save);
    await save.click();
    await expect(page.getByTitle("Remove Bookmark").first()).toBeVisible();

    /* The page, its record, `/bookmarks`, and the photo at this screen's
     * sizes. */
    await expect
      .poll(
        async () => {
          const paths = await savedPaths(page);
          return (
            paths.includes("/recipe/salt-brine") &&
            paths.includes("/bookmarks") &&
            paths.some((path) => path.startsWith(PHOTO))
          );
        },
        { timeout: 20_000, message: "salt-brine kept with its photo" },
      )
      .toBe(true);
    /* Asked for persistent storage once, the answer recorded. */
    expect(
      await page.evaluate(() => localStorage.getItem("recipe-storage-persist")),
    ).toMatch(/"persisted":(true|false)/);

    /* The browser online, the editor not answering this page (a LAN
     * address off the LAN, Dc3): the worker's fetch fails, the saved copy
     * opens, and the controls still wait. (In Chromium, `context.route`
     * sees the worker's own fetches; `page.route` would not.) */
    const recipeOnly = (url: URL) => url.pathname === "/recipe/salt-brine";
    await context.route(recipeOnly, (route) => route.abort());
    try {
      await page.goto("/recipe/salt-brine");
      await expect(
        page.getByRole("heading", { level: 1, name: "Salt Brine" }),
      ).toBeVisible();
      await expect(page.getByTestId("kept-copy")).toContainText(
        "Saved copy from",
      );
      const reason = page
        .getByTestId("offline-disabled")
        .filter({ hasText: "Delete, Edit, Copy and Feature" });
      await expect(reason).toBeVisible();
      await expect(
        reason.getByRole("button", { name: "Reload" }),
      ).toBeVisible();
    } finally {
      await context.unroute(recipeOnly);
    }

    /* 72a: every recipe is on the device too, as data. */
    await expect
      .poll(
        () =>
          page.evaluate(async () =>
            /* The last thing written: the cache itself is there sooner. */
            Boolean(
              await (
                await caches.open("library-v1")
              ).match("/__library__/about"),
            ),
          ),
        { timeout: 25_000, message: "the library kept" },
      )
      .toBe(true);

    await context.setOffline(true);
    try {
      await page.goto("/recipe/salt-brine");
      await expect(
        page.getByRole("heading", { level: 1, name: "Salt Brine" }),
      ).toBeVisible();
      await expect(page.getByTestId("kept-copy")).toContainText(
        "Saved copy from",
      );
      await expect.poll(() => photoLoaded(page)).toBe(true);
      /* The write controls wait for the editor, and say why. */
      const reasons = page.getByTestId("offline-disabled");
      await expect(
        reasons.filter({ hasText: "Delete, Edit, Copy and Feature" }),
      ).toBeVisible();
      /* Adding to the list doesn't: it is kept here until then. */
      await expect(
        page.getByRole("button", { name: "Add to list", exact: true }),
      ).toBeEnabled();
      /* Edit is inside the inert actions: it can't take focus (Playwright's
       * role queries don't count `inert` as hidden, so the page judges). */
      const edit = page.locator('a[href="/recipe/salt-brine/edit"]');
      await expect(edit).toHaveCount(1);
      expect(
        await edit.evaluate((link: HTMLElement) => {
          link.focus();
          return {
            inert: link.closest("[inert]") !== null,
            focused: document.activeElement === link,
          };
        }),
      ).toEqual({ inert: true, focused: false });

      /* Another recipe saved (in another tab, say) that was never kept:
       * listed, not linked. */
      await page.evaluate(() => {
        const saved = JSON.parse(
          localStorage.getItem("recipe_bookmarks") ?? "[]",
        ) as object[];
        saved.push({ slug: "onion-soup", name: "Onion Soup", date: 1 });
        saved.push({ slug: "lost-pie", name: "Lost Pie", date: 2 });
        localStorage.setItem("recipe_bookmarks", JSON.stringify(saved));
      });
      await page.goto("/bookmarks");
      await expect(page.getByTestId("bookmarks-offline")).toContainText(
        "2 of 3 saved recipes are kept on this device",
      );
      const main = page.getByRole("main");
      await expect(
        main.getByRole("link", { name: /Salt Brine/ }),
      ).toBeVisible();
      /* Never opened here: drawn from the library (72a). */
      await expect(
        main.getByRole("link", { name: /Onion Soup/ }),
      ).toBeVisible();
      await expect(page.getByTestId("bookmark-not-kept")).toContainText(
        "Lost Pie",
      );
    } finally {
      await context.setOffline(false);
    }

    /* Online again: every card links, and unsaving drops the copy. */
    await page.goto("/bookmarks");
    await expect(page.getByTestId("bookmarks-offline")).toHaveCount(0);
    await page.goto("/recipe/salt-brine");
    const unsave = page.getByTitle("Remove Bookmark").first();
    await expectHydrated(unsave);
    await unsave.click();
    await expect
      .poll(
        async () =>
          (await savedPaths(page)).filter(
            (path) => path === "/recipe/salt-brine" || path.startsWith(PHOTO),
          ),
        { timeout: 20_000 },
      )
      .toEqual([]);
  });
});
