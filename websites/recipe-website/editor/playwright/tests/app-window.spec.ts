import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";

/*
 * 70b: the installed app's one window (`src/pwa/shell/`). Playwright's pages
 * are browser tabs, so `asApp` makes `matchMedia` answer as an installed
 * app's window does, in every page of the context, and stands in for
 * `launchQueue`, which only an installed app is given. What Chromium itself
 * does with an installed app was measured by hand (`agent-epic-70.md`, 70b).
 */

type Launcher = {
  /** The page takes launches: its shell has started. */
  ready(): boolean;
  launch(url: string): void;
  /** "Open in app": the live page moves from a tab into the app window. */
  becomeApp(): void;
};

async function asApp(context: BrowserContext) {
  await context.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    /* `next dev`'s badge sits on the Open pages button. */
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none }";
      document.documentElement.append(style);
    });
    /* `?tab` starts as a browser tab. */
    let app = !location.search.includes("tab");
    const browser = Object.assign(new EventTarget(), { matches: !app });
    window.matchMedia = (query: string) =>
      query === "(display-mode: standalone)"
        ? real(app ? "all" : "not all")
        : query === "(display-mode: browser)"
          ? (browser as unknown as MediaQueryList)
          : real(query);
    let consumer: ((params: { targetURL: string }) => void) | undefined;
    /* A getter with no setter: assigning to it throws. */
    Object.defineProperty(window, "launchQueue", {
      configurable: true,
      value: {
        setConsumer(next: typeof consumer) {
          consumer = next;
        },
      },
    });
    Object.assign(window, {
      launcher: {
        ready: () => consumer !== undefined,
        launch(url: string) {
          consumer?.({ targetURL: new URL(url, location.href).href });
        },
        becomeApp() {
          app = true;
          browser.matches = false;
          browser.dispatchEvent(new Event("change"));
        },
      },
    });
  });
}

async function launch(page: Page, url: string) {
  await page.waitForFunction(() =>
    (window as unknown as { launcher: Launcher }).launcher.ready(),
  );
  await page.evaluate(
    (to) => (window as unknown as { launcher: Launcher }).launcher.launch(to),
    url,
  );
}

/** The shell has started here: it writes its record as it does. */
async function shellReady(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("recipe-shell:pages")),
    )
    .toBeTruthy();
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await shellReady(page);
}

/** The Open pages list, as [title, address] rows. */
async function openPages(page: Page): Promise<string[]> {
  await page.getByTestId("open-pages").click();
  const rows = page
    .getByTestId("open-pages-list")
    .getByRole("button", { name: /^(?!Open |Close )/ });
  await expect(rows.first()).toBeVisible();
  const said = await rows.allInnerTexts();
  await page.keyboard.press("Escape");
  return said.map((text) => text.split("\n").filter(Boolean).join(" | "));
}

/** A second window as a click opens it: no opener, one history entry. */
async function secondWindow(page: Page, url: string): Promise<Page> {
  const opened = page.context().waitForEvent("page");
  await page.evaluate((to) => {
    window.open(to, "_blank", "noopener");
  }, url);
  return opened;
}

const masthead = (page: Page) => page.getByRole("banner");
const link = (page: Page, name: string) =>
  masthead(page).getByRole("link", { name, exact: true });

test.describe("70b: one app window", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("middle and ctrl clicks open behind, shift in front, and no window opens", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page, "/");
    const windows: string[] = [];
    context.on("page", (p) => windows.push(p.url()));
    await expect(page.getByTestId("open-pages")).toHaveCount(0);

    await link(page, "Drinks").click({ button: "middle" });
    await expect(page.getByTestId("shell-notice")).toContainText(
      "Opened behind this page: Drinks",
    );
    /* The same address again is the same page. */
    await link(page, "Drinks").click({ modifiers: ["Control"] });
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (2)");
    await expect(page).toHaveURL(/\/$/);

    await link(page, "Plans").click({ modifiers: ["Shift"] });
    await expect(page).toHaveURL(/\/groups$/);
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (3)");
    expect((await openPages(page)).slice(1)).toEqual([
      "Drinks | /drinks",
      expect.stringMatching(/\| This page$/),
    ]);

    /* Back is the page before the switch, and it is the live one again. */
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expect
      .poll(async () => (await openPages(page))[0])
      .toMatch(/\| This page$/);
    expect(windows).toEqual([]);
  });

  test("Open pages goes to a page, closes one, and survives a reload", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page, "/");
    await link(page, "Drinks").click({ button: "middle" });
    await link(page, "Plans").click({ button: "middle" });
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (3)");
    await page.reload();
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (3)");

    await page.getByTestId("open-pages").click();
    await page.getByRole("button", { name: /^Drinks/ }).click();
    await expect(page).toHaveURL(/\/drinks$/);

    await page.getByTestId("open-pages").click();
    await page.getByRole("button", { name: /^Close Plans/ }).click();
    await expect(
      page.getByTestId("open-pages-list").getByRole("listitem"),
    ).toHaveCount(2);
  });

  test("in a browser tab nothing changes", async ({ page, context }) => {
    await page.goto("/");
    const popup = context.waitForEvent("page");
    await link(page, "Drinks").click({ modifiers: ["Control"] });
    const tab = await popup;
    await expect(tab).toHaveURL(/\/drinks$/);
    /* A second tab is not a second window: neither hands off nor closes. */
    await expect(tab.getByRole("banner")).toBeVisible();
    await tab.waitForLoadState("networkidle");
    expect(tab.isClosed()).toBe(false);
    await expect(page).toHaveURL(/\/$/);
    for (const p of [page, tab]) {
      await expect(p.getByTestId("shell-notice")).toHaveCount(0);
      expect(
        await p.evaluate(() => sessionStorage.getItem("recipe-shell:pages")),
      ).toBeNull();
    }
    await page.bringToFront();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByPlaceholder(/Search recipes or jump/)).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Open in new window" }),
    ).toHaveCount(0);
  });

  test("a second window hands its page to the first and closes", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page, "/");
    const second = await secondWindow(page, "/drinks");
    await expect.poll(() => second.isClosed()).toBe(true);
    await expect(page).toHaveURL(/\/drinks$/);
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (2)");
  });

  test("a window in use never hands off: not on a reload, nor as a tab that joins the app", async ({
    page,
    context,
  }) => {
    await asApp(context);
    /* `?kept`: a window with a record of its own, as after a reload. */
    await context.addInitScript(() => {
      if (location.search !== "?kept") return;
      sessionStorage.setItem(
        "recipe-shell:pages",
        JSON.stringify({
          pages: {
            v: 1,
            pages: [{ id: "k", url: "/drinks?kept", title: "Drinks" }],
            active: "k",
            owners: {},
          },
          session: null,
          window: "",
          lastLaunch: null,
          going: null,
        }),
      );
    });
    await open(page, "/");
    const kept = await secondWindow(page, "/drinks?kept");
    const tab = await secondWindow(page, "/drinks?tab");
    await expect(tab.getByRole("banner")).toBeVisible();
    await tab.waitForLoadState("networkidle");
    await tab.evaluate(() =>
      (window as unknown as { launcher: Launcher }).launcher.becomeApp(),
    );
    await shellReady(tab);
    /* Longer than a hand-off waits for its answer. */
    await tab.waitForTimeout(2_000);
    expect([kept.isClosed(), tab.isClosed()]).toEqual([false, false]);
    await expect(page.getByTestId("open-pages")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });

  test("a switch the router makes with a full load keeps the page it left", async ({
    page,
    context,
  }) => {
    await asApp(context);
    /* As after a deploy: Next can't use the answer, and loads the page. */
    await page.route("**/drinks*", (route) =>
      route.request().headers().rsc ? route.abort() : route.continue(),
    );
    await open(page, "/groups");
    await link(page, "Drinks").click({ button: "middle" });
    await page.getByRole("button", { name: "Go to it" }).click();
    await expect(page).toHaveURL(/\/drinks$/);
    await expect
      .poll(() => openPages(page))
      .toEqual([
        expect.stringMatching(/\| \/groups$/),
        expect.stringMatching(/\| This page$/),
      ]);
  });

  test("a link followed during a slow switch leaves the waiting page as it was", async ({
    page,
    context,
  }) => {
    await asApp(context);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/groups*", async (route) => {
      await held;
      await route.continue().catch(() => undefined);
    });
    await open(page, "/");
    await link(page, "Plans").click({ button: "middle" });
    await page.getByRole("button", { name: "Go to it" }).click();
    await link(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    release();
    await expect
      .poll(() => openPages(page))
      .toEqual([
        expect.stringMatching(/\| This page$/),
        expect.stringMatching(/\| \/groups$/),
      ]);
  });

  test("a launch opens beside the page; the icon only comes back to it", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page, "/drinks");
    /* The launch that opened this window is its own page, whatever its
     * address led to; the same address later is a new launch. */
    await launch(page, "/groups");
    await page.waitForTimeout(500);
    await expect(page.getByTestId("open-pages")).toHaveCount(0);
    await expect(page).toHaveURL(/\/drinks$/);

    await launch(page, "/groups");
    await expect(page).toHaveURL(/\/groups$/);
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (2)");

    await launch(page, "/");
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (2)");
    await expect(page).toHaveURL(/\/groups$/);
  });

  test("a form keeps its place: a shared link waits, and what was typed stays", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await page.goto("/");
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.goto("/new-recipe");
    await expect(page).toHaveURL(/\/new-recipe$/);
    await shellReady(page);
    const name = page.getByLabel("Name", { exact: true }).first();
    await expectHydrated(name);
    await name.fill("Half a recipe");

    await launch(page, "/new-recipe");
    await launch(
      page,
      `/share?url=${encodeURIComponent("https://site.example/dal")}`,
    );
    await expect(page.getByTestId("shell-notice")).toContainText(
      "is waiting in Open pages",
    );
    await expect(page).toHaveURL(/\/new-recipe$/);
    await expect(name).toHaveValue("Half a recipe");

    await page.getByRole("button", { name: "Go to it" }).click();
    await expect(page).toHaveURL(/\/new-recipe\?import=https%3A%2F%2Fsite/);
  });

  test("⌘K's Open in new window opens one that stays, with pages of its own", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page, "/drinks");
    await link(page, "Plans").click({ button: "middle" });
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder(/Search recipes or jump/).fill("new window");
    const opened = context.waitForEvent("page");
    await page.getByRole("option", { name: "Open in new window" }).click();
    const second = await opened;
    await shellReady(second);
    await expect(second).toHaveURL(/\/drinks$/);
    await expect(second.getByTestId("open-pages")).toHaveCount(0);
    await second.reload();
    await shellReady(second);
    expect(second.isClosed()).toBe(false);
    await expect(page.getByTestId("open-pages")).toHaveText("Open pages (2)");
  });

  test("signing out forgets the other pages", async ({ page, context }) => {
    await asApp(context);
    await page.goto("/");
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.goto("/settings/account");
    await expect(page).toHaveURL(/\/settings\/account$/);
    await shellReady(page);
    await link(page, "Drinks").click({ button: "middle" });
    await expect(page.getByTestId("open-pages")).toBeVisible();
    /* Before the session ends: hold the sign-out itself. */
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/*", async (route) => {
      if (route.request().headers()["next-action"]) await held;
      await route.continue();
    });
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder(/Search recipes or jump/).fill("sign out");
    await page.getByRole("option", { name: "Sign out" }).click();
    await expect(page.getByTestId("open-pages")).toHaveCount(0);
    release();
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toHaveCount(0);
  });
});
