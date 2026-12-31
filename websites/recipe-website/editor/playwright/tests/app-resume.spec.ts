import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { asApp, launch, shellReady, tab, tabs } from "../support/appWindow";
import { expectHydrated } from "../support/hydration";

/*
 * 70c: the installed app comes back where you were. A closed window and the
 * icon are a page closed and a new one opened at the start URL in the same
 * context: its `sessionStorage` is new and `localStorage` is not, as a
 * relaunched app's are (measured with a real installed app,
 * `agent-epic-70.md`, 70c).
 */

const SLUG = "resume-pie";
const NAME = "Resume Pie";

test.use({ viewport: { width: 1000, height: 500 } });

test.beforeEach(async ({ resetData, request, createApiToken, context }) => {
  await resetData("shopping");
  const headers = { authorization: `Bearer ${await createApiToken()}` };
  for (const data of [
    {
      name: NAME,
      slug: SLUG,
      ingredients: Array.from({ length: 12 }, (_, i) => `${i + 1} cups flour`),
      instructions: Array.from({ length: 14 }, (_, i) => ({
        text: `Number ${i + 1}: rest it for ${i + 20} minutes, then stir.`,
      })),
    },
    {
      name: "Crêpes",
      slug: "crepes",
      ingredients: ["1 cup white flour", "2 eggs", "1 pinch sea salt"],
    },
  ]) {
    const made = await request.post("/api/recipes", { headers, data });
    expect(made.status()).toBe(201);
  }
  await asApp(context);
});

async function open(context: BrowserContext, path = "/"): Promise<Page> {
  const page = await context.newPage();
  await page.goto(path);
  await shellReady(page);
  return page;
}

/** The window closed as its X closes it, and the icon (or a shortcut). */
async function reopen(page: Page, path = "/"): Promise<Page> {
  const context = page.context();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => context.pages().includes(page)).toBe(false);
  return open(context, path);
}

const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

async function scrollTo(page: Page, y: number) {
  await page.evaluate((to) => window.scrollTo(0, to), y);
  await expect.poll(() => scrollY(page)).toBe(y);
}

/** A click where the page is: Playwright's own scrolls to its target. */
const follow = (page: Page, href: string, how: MouseEventInit = {}) =>
  page
    .getByRole("banner")
    .locator(`a[href="${href}"]`)
    .first()
    .dispatchEvent("click", { bubbles: true, cancelable: true, ...how });

const masthead = (page: Page, name: string) =>
  page.getByRole("banner").getByRole("link", { name, exact: true });
const cookButton = (page: Page) =>
  page.getByRole("button", { name: "Cook view" });
const cookView = (page: Page) =>
  page.getByRole("dialog", { name: `Cook view: ${NAME}` });
const tray = (page: Page) => page.getByTestId("timer-tray");

test("the icon brings back the pages, the one in front and its scroll", async ({
  context,
}) => {
  let page = await open(context, `/recipe/${SLUG}`);
  await expectHydrated(cookButton(page));
  await masthead(page, "Drinks").click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(2);
  await scrollTo(page, 700);

  page = await reopen(page);
  await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  await expect(tabs(page)).toHaveCount(2);
  await expect.poll(() => scrollY(page)).toBe(700);
  /* The start page it opened at is no page of its own, nor in the way. */
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(2);
  await expect(page.locator("html")).not.toHaveAttribute("data-resuming");

  /* It holds: the page isn't scrolled away once it has settled. */
  await page.waitForTimeout(700);
  expect(await scrollY(page)).toBe(700);
});

test("a window closed in the middle of a scroll keeps where it was", async ({
  context,
}) => {
  let page = await open(context, `/recipe/${SLUG}`);
  await expectHydrated(cookButton(page));
  await scrollTo(page, 200);
  /* Both before the next frame, when the browser would say it scrolled. */
  const saved = await page.evaluate(() => {
    window.scrollTo(0, 700);
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    return JSON.parse(localStorage.getItem("recipe-shell:session:v1")!).pages[0]
      .place.y;
  });
  expect(saved).toBe(700);

  page = await reopen(page);
  await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  await expect.poll(() => scrollY(page)).toBe(700);
});

test("back, a switch and a reload each find their own scroll", async ({
  context,
}) => {
  const page = await open(context, `/recipe/${SLUG}`);
  await expectHydrated(cookButton(page));
  await scrollTo(page, 600);
  await follow(page, "/drinks");
  await expect(page).toHaveURL(/\/drinks$/);
  await expect.poll(() => scrollY(page)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  await expect.poll(() => scrollY(page)).toBe(600);

  await page.reload();
  await expectHydrated(cookButton(page));
  await expect.poll(() => scrollY(page)).toBe(600);

  await follow(page, "/drinks", { shiftKey: true });
  await expect(page).toHaveURL(/\/drinks$/);
  await tab(page, new RegExp(`^${NAME}`)).click();
  await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  await expect.poll(() => scrollY(page)).toBe(600);
});

test("a shortcut opens in front of the pages that were open", async ({
  context,
}) => {
  let page = await open(context, `/recipe/${SLUG}`);
  await expectHydrated(cookButton(page));
  await scrollTo(page, 500);
  page = await reopen(page, "/drinks");
  await expect(page).toHaveURL(/\/drinks$/);
  await expect(tabs(page)).toHaveCount(2);
  await tab(page, new RegExp(`^${NAME}`)).click();
  await expect.poll(() => scrollY(page)).toBe(500);

  /* An address already open is that page, not a second one. */
  page = await reopen(page, "/drinks");
  await expect(tabs(page)).toHaveCount(2);
  await expect(page).toHaveURL(/\/drinks$/);
});

test("the cook view comes back at its step, with the scale; after 12 hours it does not", async ({
  context,
}) => {
  let page = await open(context, `/recipe/${SLUG}`);
  await expectHydrated(cookButton(page));
  await page
    .getByRole("group", { name: "Scale" })
    .getByRole("button", { name: /Double batch/ })
    .click();
  await cookButton(page).click();
  await cookView(page).getByTestId("cook-done").click();
  await cookView(page).getByTestId("cook-done").click();
  await expect(cookView(page).getByTestId("cook-progress")).toHaveText(
    "Step 3 of 14",
  );

  page = await reopen(page);
  await expect(cookView(page).getByTestId("cook-progress")).toHaveText(
    "Step 3 of 14",
  );
  await page.keyboard.press("Escape");
  await expect(
    page
      .getByRole("group", { name: "Scale" })
      .getByRole("button", { name: /Double batch/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await cookButton(page).click();
  await expect(cookView(page)).toBeVisible();

  /* 13 hours pass: every date kept is that much nearer. */
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => context.pages().includes(page)).toBe(false);
  const tab = await context.newPage();
  await tab.goto("/?tab");
  await tab.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (!/^(recipe-shell:session|app-state):v1/.test(key)) continue;
      const aged = localStorage
        .getItem(key)!
        .replace(
          /"until":(\d+)/g,
          (_, until) => `"until":${until - 13 * 36e5}`,
        );
      localStorage.setItem(key, aged);
    }
  });
  await tab.close();
  const later = await open(context);
  await expect(later).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  await expectHydrated(cookButton(later));
  await later.waitForTimeout(500);
  await expect(cookView(later)).toHaveCount(0);
  await expect(later.getByLabel("Multiply")).toHaveValue("");
  await cookButton(later).click();
  await expect(cookView(later).getByTestId("cook-progress")).toHaveText(
    "Step 1 of 14",
  );
});

test("a recipe opened again is at the scale it was left at", async ({
  context,
}) => {
  const scale = (of: Page) => of.getByLabel("Multiply");
  let page = await open(context, `/recipe/${SLUG}`);
  await expectHydrated(cookButton(page));
  await scale(page).fill("3");
  await expect(page.getByText("36 cups flour")).toBeVisible();

  /* From a list: a new visit to the page, not a step back to the old one. */
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: NAME })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  await expect(scale(page)).toHaveValue("3");
  await expect(page.getByText("36 cups flour")).toBeVisible();

  /* The app closed, and opened on something else first. */
  await masthead(page, "Drinks").click();
  await expect(page).toHaveURL(/\/drinks$/);
  page = await reopen(page, "/groups");
  await page.goto(`/recipe/${SLUG}`);
  await expect(scale(page)).toHaveValue("3");

  /* A plan's own scale stands, and another recipe has none. */
  await page.goto(`/recipe/${SLUG}?scale=2`);
  await expect(scale(page)).toHaveValue("2");
  await page.goto("/recipe/crepes");
  await expectHydrated(cookButton(page));
  await expect(scale(page)).toHaveValue("");
});

test("a timer runs on every page, and in the app that was closed", async ({
  context,
}) => {
  let page = await open(context, `/recipe/${SLUG}`);
  const start = page.getByRole("button", { name: /^Start timer: 20 minutes/ });
  await expectHydrated(start);
  await start.click();
  await expect(tray(page)).toHaveCount(1);
  await expect(tray(page).getByRole("link")).toHaveCount(0);

  await masthead(page, "Drinks").click();
  await expect(page).toHaveURL(/\/drinks$/);
  await expect(tray(page)).toContainText("Step 1 · 20 minutes");
  await expect(tray(page).getByRole("timer")).toHaveText(/^(20:00|19:\d\d)$/);

  page = await reopen(page);
  await expect(page).toHaveURL(/\/drinks$/);
  await expect(tray(page).getByRole("timer")).toHaveText(/^19:\d\d$/);
  /* Back to its recipe, whose button is the same timer. */
  await tray(page).getByRole("link", { name: NAME }).click();
  await expect(cookView(page)).toBeVisible();
  await expect(
    cookView(page).getByTestId("timer-tray").getByRole("timer"),
  ).toHaveText(/^19:\d\d$/);
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: /^Pause timer: 20 minutes/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Cancel Step 1" }).click();
  await expect(tray(page)).toHaveCount(0);
  page = await reopen(page);
  await expectHydrated(cookButton(page));
  await expect(tray(page)).toHaveCount(0);
});

test("two timers outlive the windows they were started in", async ({
  context,
}) => {
  let page = await open(context, `/recipe/${SLUG}`);
  const start = page.getByRole("button", { name: /^Start timer: 20 minutes/ });
  await expectHydrated(start);
  await start.click();

  /* The other in a browser tab, which keeps it over a reload too. */
  const tab = await context.newPage();
  await tab.goto("/drinks?tab");
  await expectHydrated(
    tab.getByRole("button", { name: /^Search \d+ recipes/ }),
  );
  await tab.keyboard.press("ControlOrMeta+k");
  await tab.getByPlaceholder(/Search recipes or jump/).fill("new timer");
  await tab.getByRole("option", { name: "New timer" }).click();
  const sheet = tab.getByRole("dialog", { name: "New timer" });
  await sheet.getByLabel("What is it for?").fill("Rice");
  await sheet.getByRole("button", { name: /^Start \d+ minutes/ }).click();
  const rice = (of: Page) => of.getByRole("timer", { name: /^Rice:/ });
  await expect(rice(tab)).toHaveCount(1);
  await tab.reload();
  await expect(rice(tab)).toHaveCount(1);
  /* Each stays where it was started, so nothing rings twice. */
  await expect(tray(tab).getByRole("timer")).toHaveCount(1);
  await expect(tray(page).getByRole("timer")).toHaveCount(1);

  await tab.close({ runBeforeUnload: true });
  page = await reopen(page);
  await expect(tray(page).getByRole("timer")).toHaveCount(2);
  await expect(rice(page)).toHaveCount(1);
  await expect(tray(page)).toContainText("Step 1 · 20 minutes");
});

test("two searches in one window keep their own words", async ({ context }) => {
  let page = await open(context, "/search");
  const field = (of: Page) =>
    of
      .getByRole("main")
      .getByRole("searchbox")
      .or(of.getByRole("main").getByRole("combobox"))
      .first();
  await expectHydrated(field(page));
  await field(page).fill("pie");
  await expect(page).toHaveURL(/q=pie/);
  await launch(page, "/drinks");
  await launch(page, "/search?q=crepes");
  await expect(page).toHaveURL(/q=crepes/);
  await expect(field(page)).toHaveValue("crepes");
  await page.goBack();
  await expect(page).toHaveURL(/q=pie/);
  await expect(field(page)).toHaveValue("pie");

  page = await reopen(page);
  await expect(page).toHaveURL(/q=pie/);
  await expect(field(page)).toHaveValue("pie");
});

const ask = (page: Page) =>
  page.getByLabel("What are you after?", { exact: true });

/** The curator set up (a model that is never asked), signed in. */
async function withCurator(
  context: BrowserContext,
  run: (page: Page) => Promise<void>,
) {
  const page = await context.newPage();
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  const url = encodeURIComponent("http://127.0.0.1:9");
  const set = await context.request.get(`/settings/test-llm?url=${url}`);
  expect(set.ok()).toBe(true);
  try {
    await page.goto("/curator?job=ask", { timeout: 30_000 });
    await expectHydrated(ask(page));
    await run(page);
  } finally {
    await context.request.get("/settings/test-llm");
  }
}

test("the curator's typed ask comes back", async ({ context }) => {
  await withCurator(context, async (first) => {
    let page = first;
    await ask(page).fill("A plan of my own words");

    page = await reopen(page);
    await expect(page).toHaveURL(/\/curator\?job=ask$/);
    await expect(ask(page)).toHaveValue("A plan of my own words");

    /* Carried to another job, unchanged, they are kept there too. */
    await page.getByRole("link", { name: "All jobs" }).click();
    await page
      .getByTestId("curator-jobs")
      .getByRole("link", { name: "Plan dinners" })
      .click();
    await expect(page).toHaveURL(/\/curator\?job=plan$/);
    await expect(ask(page)).toHaveValue("A plan of my own words");
    page = await reopen(page);
    await expect(page).toHaveURL(/\/curator\?job=plan$/);
    await expect(ask(page)).toHaveValue("A plan of my own words");
  });
});

test("two asks open at once are never each other's", async ({ context }) => {
  await withCurator(context, async (page) => {
    /* The first row is the home page they signed in on. */
    const goTo = async (row: 1 | 2) => {
      await tabs(page).nth(row).getByRole("button").first().click();
    };
    await ask(page).fill("The first ask");
    /* The curator holds its place, so the second opens behind it. */
    await launch(page, "/curator?prompt=handed");
    await page.getByRole("button", { name: "Go to it" }).click();
    await expect(ask(page)).toHaveValue("handed");
    await ask(page).fill("The second ask");
    await goTo(1);
    await expect(ask(page)).toHaveValue("The first ask");
    await goTo(2);
    await expect(ask(page)).toHaveValue("The second ask");
    await page.goBack();
    await expect(ask(page)).toHaveValue("The first ask");
    await page.goForward();
    await expect(ask(page)).toHaveValue("The second ask");

    /* Now both at one address: the second goes there by a plain link. */
    await masthead(page, "Drinks").click();
    await expect(page).toHaveURL(/\/drinks$/);
    await follow(page, "/curator");
    await expect(page).toHaveURL(/\/curator$/);
    await page
      .getByTestId("curator-jobs")
      .getByRole("link", { name: "Something else" })
      .click();
    await expect(page).toHaveURL(/\/curator\?job=ask$/);
    await ask(page).fill("The third ask");
    await goTo(1);
    await expect(ask(page)).toHaveValue("The first ask");
    await goTo(2);
    await expect(ask(page)).toHaveValue("The third ask");
  });
});

test("a sign-in that ran out keeps the session for the same person", async ({
  context,
}) => {
  let page = await context.newPage();
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto("/settings/account");
  await expect(page).toHaveURL(/\/settings\/account$/);
  await shellReady(page);
  await masthead(page, "Drinks").click({ button: "middle" });
  /* Home, where they signed in, is the third. */
  await expect(tabs(page)).toHaveCount(3);

  await context.clearCookies();
  page = await reopen(page);
  await expect(page.locator("html")).not.toHaveAttribute("data-resuming");
  await expect(page).toHaveURL(/\/$/);
  await expect(tabs(page)).toHaveCount(1);
  await signIn(page);
  await expect(tabs(page)).toHaveCount(3);
});

test("the shopping walkthrough comes back at its card", async ({ context }) => {
  let page = await context.newPage();
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeAttached();
  for (const recipe of ["buttermilk-pancakes", "crepes"]) {
    const added = await page.request.post("/api/shopping", {
      data: { recipe },
    });
    expect(added.ok()).toBe(true);
  }
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.reload();
  const walk = (of: Page) => of.getByTestId("shopping-walkthrough");
  const skip = walk(page).getByRole("button", {
    name: "Skip: all-purpose flour",
  });
  await expectHydrated(skip);
  await skip.click();
  await expect(walk(page)).toContainText("1 skipped");
  await expect(skip).toHaveCount(0);
  const card = await walk(page).getByRole("heading").allInnerTexts();
  /* The shell keeps it, and may start after the page can be used. */
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("recipe-shell:session:v1")),
    )
    .toContain('"status":"skipped"');

  page = await reopen(page);
  await page.setViewportSize({ width: 1200, height: 700 });
  await expect(page).toHaveURL(/\/shopping$/);
  await expect(walk(page)).toContainText("1 skipped");
  await expect(
    walk(page).getByRole("button", { name: "Skip: all-purpose flour" }),
  ).toHaveCount(0);
  await expect(walk(page).getByRole("heading")).toHaveText(card);
});

test("signing out leaves nothing to come back to", async ({ context }) => {
  let page = await context.newPage();
  await page.goto("/");
  await signIn(page);
  await expect(
    page.getByRole("button", { name: "Sign Out", exact: true }),
  ).toBeVisible();
  await page.goto("/settings/account");
  await expect(page).toHaveURL(/\/settings\/account$/);
  await masthead(page, "Drinks").click({ button: "middle" });
  await expect(tabs(page)).not.toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search recipes or jump/).fill("sign out");
  await page.getByRole("option", { name: "Sign out" }).click();
  await expect(tabs(page)).toHaveCount(1);
  await expect
    .poll(async () =>
      (await context.cookies()).some(({ name }) => /session_token/.test(name)),
    )
    .toBe(false);
  page = await reopen(page);
  await page.waitForTimeout(1_000);
  await expect(tabs(page)).toHaveCount(1);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "/settings/account",
  );
});

test("signing out in a tab clears what the app would save", async ({
  context,
}) => {
  const page = await context.newPage();
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
  await page.goto("/settings/account");
  await shellReady(page);
  await masthead(page, "Drinks").click({ button: "middle" });
  await expect(tabs(page)).not.toHaveCount(1);
  const tab = await context.newPage();
  await tab.goto("/?tab");
  await expectHydrated(
    tab.getByRole("button", { name: /^Search \d+ recipes/ }),
  );
  await tab.keyboard.press("ControlOrMeta+k");
  await tab.getByPlaceholder(/Search recipes or jump/).fill("sign out");
  await tab.getByRole("option", { name: "Sign out" }).click();
  await expect(tabs(page)).toHaveCount(1);
  await page.close({ runBeforeUnload: true });
  await tab.waitForTimeout(500);
  expect(
    await tab.evaluate(() => localStorage.getItem("recipe-shell:session:v1")),
  ).toBeNull();
});

test("another window keeps to itself: the icon brings back the main one", async ({
  context,
}) => {
  let page = await open(context, "/drinks");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search recipes or jump/).fill("new window");
  const opened = context.waitForEvent("page");
  await page.getByRole("option", { name: "Open in new window" }).click();
  const second = await opened;
  await shellReady(second);
  await masthead(second, "Plans").click();
  await expect(second).toHaveURL(/\/groups$/);
  await second.close({ runBeforeUnload: true });
  page = await reopen(page);
  await expect(page).toHaveURL(/\/drinks$/);
  await expect(tabs(page)).toHaveCount(1);
});

test("in a browser tab nothing is kept", async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`/recipe/${SLUG}?tab`);
  await expectHydrated(cookButton(page));
  await scrollTo(page, 400);
  await page.close({ runBeforeUnload: true });
  const next = await context.newPage();
  await next.goto("/?tab");
  await expect(next.getByRole("banner")).toBeVisible();
  await next.waitForTimeout(500);
  await expect(next).toHaveURL(/\/\?tab$/);
  expect(
    await next.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.startsWith("recipe-shell")),
    ),
  ).toEqual([]);
});
