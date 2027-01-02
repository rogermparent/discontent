import type { BrowserContext, Page, Route } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolationsScrolled } from "../support/a11y";
import { expectHydrated } from "../support/hydration";
import { fillSignInForm, searchFor } from "../support/helpers";

/*
 * 72a: the installed app with the editor out of reach, as on mobile data away
 * from home: the browser is online, the editor's address isn't there, and the
 * public site is. Any recipe, plan or tag opens from the library (`/away`),
 * the public site's copy stands in when it is newer, and the editor's own
 * pages come back by themselves.
 *
 * `context.route` sees the worker's own fetches in Chromium, so the two hosts
 * are played here: the editor's requests fail, or hang as a phone network
 * leaves them, and the public site answers with the editor's own library,
 * changed. As every spec that needs a worker: a production build only.
 */
test.use({ serviceWorkers: "allow", viewport: { width: 414, height: 896 } });
test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "The service worker registers in a production build only (64b).",
);

const SITE = "https://recipes.example.com";
const DAY = 24 * 60 * 60 * 1000;

interface Library {
  asOf: number;
  recipes: Record<string, Record<string, unknown>>;
  versions: Record<string, string>;
}

/** Signed in, under the worker, with the library and search kept. */
async function atHome(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) =>
      navigator.serviceWorker.addEventListener("controllerchange", () =>
        resolve(),
      ),
    );
  });
  /* The new session's purge is done: it drops any keep begun before it. */
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("recipe-sw-session")))
    .toMatch(/^owner:[0-9a-f]+$/);
  await page.reload();
  await expect
    .poll(() => libraryKept(page), {
      timeout: 25_000,
      message: "the library kept",
    })
    .toBe("editor");
}

/** Whose library the device has: "editor", "site", or null. */
const libraryKept = (page: Page) =>
  page.evaluate(async () => {
    if (!(await caches.has("library-v1"))) return null;
    const hit = await (await caches.open("library-v1")).match("/__library__");
    return hit?.headers.get("x-library-source") ?? null;
  });

/** Leave home: nothing the page or its worker asks of the editor arrives. */
async function leave(
  context: BrowserContext,
  baseURL: string,
  how: "refused" | "silent" = "refused",
) {
  const { origin } = new URL(baseURL);
  const editor = (url: URL) => url.origin === origin;
  const gone = (route: Route) => {
    if (how === "refused") return route.abort("addressunreachable");
    /* Sent, and never answered. */
    return undefined;
  };
  await context.route(editor, gone);
  return () => context.unroute(editor, gone);
}

/** The public site: `library` as it published it, and what it was asked. */
async function publicSite(context: BrowserContext, library?: Library) {
  const asked: { url: string; method: string; cookie?: string }[] = [];
  await context.route(
    (url) => url.origin === SITE,
    async (route) => {
      const request = route.request();
      asked.push({
        url: request.url(),
        method: request.method(),
        cookie: (await request.allHeaders()).cookie,
      });
      const { pathname } = new URL(request.url());
      const headers = { "access-control-allow-origin": "*" };
      if (library && pathname === "/library/about") {
        return route.fulfill({
          headers,
          json: { format: 1, asOf: library.asOf, recipes: 1 },
        });
      }
      if (library && pathname === "/library/all") {
        return route.fulfill({ headers, json: library });
      }
      return route.fulfill({ status: 404, headers, body: "" });
    },
  );
  return asked;
}

const bar = (page: Page) => page.getByTestId("away-bar");

test.describe("Away from the editor (72a)", () => {
  test.beforeEach(async ({ resetData, writeSettings }) => {
    await resetData("shopping");
    await writeSettings({ siteAddress: SITE });
  });
  test.afterEach(async ({ context, writeSettings }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await writeSettings({});
  });

  test("opens recipes and plans never visited, and says which copy", async ({
    page,
    context,
    baseURL,
  }) => {
    await atHome(page);
    const asked = await publicSite(context);
    await leave(context, baseURL!);

    await page.goto("/recipe/spanish-omelette");
    await expect(
      page.getByRole("heading", { level: 1, name: "Spanish Omelette" }),
    ).toBeVisible();
    await expect(bar(page)).toContainText("The editor is out of reach");
    await expect(bar(page)).toHaveAttribute("data-source", "editor");
    await expect(page.getByText("1/4 cup olive oil").first()).toBeVisible();
    await test.info().attach("away-recipe", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    /* From page to page: no load, so no wait. */
    await page.evaluate(() => Object.assign(window, { stayed: true }));
    await page.goto("/groups");
    await page.evaluate(() => Object.assign(window, { stayed: true }));
    const plan = page
      .getByTestId("group-list")
      .getByRole("link", { name: "Weeknight Dinners" });
    await plan.click();
    await expect(page).toHaveURL(/\/group\/weeknight-dinners$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Weeknight Dinners" }),
    ).toBeVisible();
    await page
      .getByRole("main")
      .getByRole("link", { name: "Onion Soup" })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Onion Soup" }),
    ).toBeVisible();
    expect(await page.evaluate(() => "stayed" in window)).toBe(true);
    await page.goBack();
    await expect(
      page.getByRole("heading", { level: 1, name: "Weeknight Dinners" }),
    ).toBeVisible();

    /* Asked how new it is, with nothing of this device's. */
    expect(asked.length).toBeGreaterThan(0);
    for (const { method, cookie } of asked) {
      expect(method).toBe("GET");
      expect(cookie).toBeUndefined();
    }
  });

  test("shows the public site's newer recipes, then the editor's again", async ({
    page,
    context,
    baseURL,
    request,
  }) => {
    await atHome(page);
    const library: Library = await (await request.get("/library/all")).json();
    library.asOf = Date.now() + DAY;
    library.recipes["porch-pie"] = {
      ...library.recipes["onion-soup"],
      name: "Porch Pie",
      date: Date.now(),
    };
    library.versions["porch-pie"] = "new";
    await publicSite(context, library);
    const back = await leave(context, baseURL!);

    await page.goto("/recipes");
    await expect(bar(page)).toHaveAttribute("data-source", "site");
    await expect(bar(page)).toContainText("your public site’s copy");
    const pie = page.getByRole("link", { name: /Porch Pie/ }).first();
    await expect(pie).toBeVisible();
    await test.info().attach("away-public-site", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await pie.click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Porch Pie" }),
    ).toBeVisible();

    /* Home again: the bar says so, and the editor's own page comes back. */
    await back();
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(bar(page)).toContainText("The editor is back.");
    await page.goto("/recipe/spanish-omelette");
    await expect(
      page.getByRole("heading", { level: 1, name: "Spanish Omelette" }),
    ).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByTestId("kept-copy")).toHaveCount(0);
  });

  test("opens the pages made from every recipe", async ({
    page,
    context,
    baseURL,
    resetData,
  }) => {
    test.slow();
    await resetData("drinks-bar");
    await atHome(page);
    /* With the owner's own list of what's on hand. */
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const kept = await caches.open("library-v1");
            const mine = await kept.match("/__mine__");
            return (await mine?.text())?.includes("tonic water") ?? false;
          }),
        { timeout: 25_000 },
      )
      .toBe(true);
    await publicSite(context);
    await leave(context, baseURL!);
    const main = page.getByRole("main");
    /* Each fits the phone, reads well, and is pictured for a person to see. */
    const look = async (name: string) => {
      await expect(bar(page)).toContainText("The editor is out of reach");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
        `${name} scrolls sideways`,
      ).toBeLessThanOrEqual(0);
      await expectNoViolationsScrolled(page, { include: ["main"] });
      await test.info().attach(`away-${name}`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    };

    await page.goto("/make");
    /* The list saved in the editor is here to count from. */
    const saved = page.getByRole("radio", { name: /^Saved list\s*2 items/ });
    await expectHydrated(saved);
    await saved.check();
    await expect(
      page
        .getByTestId("make-can")
        .getByRole("link", { name: /Gin and Tonic/ })
        .first(),
    ).toBeVisible();
    await expect(page.getByTestId("make-away")).toHaveCount(0);
    await look("make");

    await page.goto("/in-season");
    await expect(page.getByTestId("in-season-lead")).toBeVisible();
    await look("in-season");

    await page.goto("/compare?r=gin-and-tonic,vodka-sour");
    await expect(page.getByTestId("compare-summary")).toBeVisible();
    await look("compare");
    await main.getByRole("button", { name: "Remove Vodka Sour" }).click();
    await expect(page).toHaveURL(/\/compare\?r=gin-and-tonic$/);

    await page.goto("/year");
    await expect(page).toHaveURL(/\/year\/\d{4}$/);
    await expect(page.getByTestId("year-lead")).toContainText(
      "joined the book",
    );
    await look("year");

    /* From the drinks, with no load. */
    await page.goto("/drinks");
    await page.evaluate(() => Object.assign(window, { stayed: true }));
    await expect(main.getByRole("link", { name: "Take orders" })).toHaveCount(
      0,
    );
    await main.getByRole("link", { name: "Mix a round" }).click();
    await page.getByLabel("Find a drink").fill("vodka sour");
    await main.getByRole("button", { name: "Add Vodka Sour" }).click();
    await main.getByRole("button", { name: "Make it" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Your round" }),
    ).toBeVisible();
    expect(await page.evaluate(() => "stayed" in window)).toBe(true);
    await look("round");

    await page.goto("/drinks/party");
    await expect(page.getByTestId("party-total")).toBeVisible();
    await look("party");
    await main.getByRole("button", { name: /to the shopping list$/ }).click();
    await expect(page.getByTestId("shopping-add-result")).toContainText(
      "Kept on this device. It goes on Main list when you’re home.",
    );
    await expect(page.getByTestId("outbox-bar")).toContainText(
      "1 change waiting.",
    );

    /* What does need the editor says so. */
    await page.goto("/drinks/bar");
    await expect(page.getByTestId("offline-page")).toBeVisible();
  });

  test("keeps the scale and the ticks across the switch", async ({
    page,
    context,
    baseURL,
  }) => {
    await atHome(page);
    const written = () =>
      page.evaluate(() =>
        Object.fromEntries(
          Object.entries({ ...localStorage }).filter(([key]) =>
            key.includes("onion-soup"),
          ),
        ),
      );
    await page.goto("/recipe/onion-soup");
    const multiplier = page.getByLabel("Multiply", { exact: true }).first();
    await expectHydrated(multiplier);
    await multiplier.fill("2");
    await expect.poll(async () => Object.keys(await written())).not.toEqual([]);
    const before = await written();

    await publicSite(context);
    const back = await leave(context, baseURL!);
    /* Drawn from the library, not the kept page: from a plan. */
    await page.goto("/group/weeknight-dinners");
    await expect(bar(page)).toBeVisible();
    await page
      .getByRole("main")
      .getByRole("link", { name: "Onion Soup" })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Onion Soup" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Multiply", { exact: true }).first(),
    ).toHaveValue("2");

    await back();
    await page.goto("/recipe/onion-soup");
    await expect(bar(page)).toHaveCount(0);
    await expect(
      page.getByLabel("Multiply", { exact: true }).first(),
    ).toHaveValue("2");
    expect(Object.keys(await written())).toEqual(
      expect.arrayContaining(Object.keys(before)),
    );
  });

  test("a network that says nothing costs seconds, not minutes", async ({
    page,
    context,
    baseURL,
  }) => {
    await atHome(page);
    await publicSite(context);
    await leave(context, baseURL!, "silent");
    const started = Date.now();
    await page.goto("/recipe/spanish-omelette", { waitUntil: "commit" });
    await expect(
      page.getByRole("heading", { level: 1, name: "Spanish Omelette" }),
    ).toBeVisible();
    /* 2.3 s to know, then half a second; the browser's own limit is minutes. */
    expect(Date.now() - started).toBeLessThan(10_000);
    await page.goto("/search?q=potatoes", { waitUntil: "commit" });
    await expect(
      page.getByRole("main").getByRole("heading", { name: "Spanish Omelette" }),
    ).toBeVisible();
    await searchFor(page, "lemonade");
    await expect(
      page.getByRole("main").getByRole("heading", { name: "Lemonade" }),
    ).toBeVisible();
  });

  test("signing out clears the library", async ({ page, context, baseURL }) => {
    await atHome(page);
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
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem("recipe-sw-session")),
      )
      .toBe("guest");
    expect(await libraryKept(page)).toBeNull();
    /* The shell comes back after the purge, signed out. */
    await expect
      .poll(() =>
        page.evaluate(async () =>
          Boolean(await caches.match("/offline", { ignoreVary: true })),
        ),
      )
      .toBe(true);
    const asked = await publicSite(context);
    await leave(context, baseURL!);
    await page.goto("/recipe/spanish-omelette");
    await expect(page.getByTestId("offline-page")).toBeVisible();
    expect(asked).toEqual([]);
  });
});
