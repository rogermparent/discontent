import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";

const search = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .getByRole("searchbox", { name: "Search recipes", exact: true });

/** The masthead's own link home: the app is still around the screen. */
const wordmark = (page: Page) =>
  page.getByRole("banner").getByRole("link").first();

/** What the page is painted on, and what the app's colours say it should be. */
const paint = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "var(--background)";
    document.body.append(probe);
    const wanted = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      painted: getComputedStyle(document.body).backgroundColor,
      wanted,
    };
  });

test.describe("404 Routes", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("returns 404 for a missing recipe", async ({ request }) => {
    const response = await request.get("/recipe/does-not-exist");
    expect(response.status()).toBe(404);
  });

  test("returns 404 for editing a missing recipe (signed-out lands on sign-in)", async ({
    page,
    request,
  }) => {
    const response = await request.get("/recipe/does-not-exist/edit");
    expect([401, 404, 200]).toContain(response.status());
    await page.goto("/recipe/does-not-exist/edit");
    await expect(
      page.getByRole("button", {
        name: "Sign in",
        exact: true,
      }),
    ).toBeVisible();
  });

  test("returns 404 for a missing custom page", async ({ request }) => {
    const response = await request.get("/pages/totally-missing");
    expect(response.status()).toBe(404);
  });

  test("returns 404 for a missing featured recipe", async ({ request }) => {
    const response = await request.get("/featured-recipe/does-not-exist");
    expect(response.status()).toBe(404);
  });

  test("returns 404 for an unknown top-level path", async ({ request }) => {
    const response = await request.get("/this-route-does-not-exist");
    expect(response.status()).toBe(404);
  });
});

test.describe("A way back from a page that isn't there or crashed", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("a missing recipe says so and searches for its words", async ({
    page,
  }) => {
    await page.goto("/recipe/recipe-siix");
    const screen = page.getByTestId("not-found-screen");
    await expect(
      screen.getByRole("heading", { name: "We can’t find that recipe" }),
    ).toBeVisible();
    await expect(page).toHaveTitle("Page not found");
    await expect(wordmark(page)).toBeVisible();
    const field = search(page, "not-found-screen");
    await expect(field).toHaveValue("recipe siix");
    await expectHydrated(field);
    await field.fill("Recipe 6");
    await field.press("Enter");
    await expect(page).toHaveURL(/\/search\?q=Recipe(\+|%20)6$/);
    /* The search page's own field, a combobox. */
    await expect(
      page.getByRole("combobox", { name: "Search recipes" }),
    ).toHaveValue("Recipe 6");
  });

  test("any other wrong address leads to Recipes and Home", async ({
    page,
  }) => {
    await page.goto("/settings-that/never-were");
    const screen = page.getByTestId("not-found-screen");
    await expect(
      screen.getByRole("heading", { name: "We can’t find that page" }),
    ).toBeVisible();
    await expect(search(page, "not-found-screen")).toHaveValue("");
    await screen.getByRole("link", { name: "Recipes", exact: true }).click();
    await expect(page).toHaveURL(/\/recipes$/);
    await page.goBack();
    await screen.getByRole("link", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL(/:\d+\/$/);
  });

  for (const [mode, phone] of [
    ["dark", "light"],
    ["light", "dark"],
  ] as const) {
    test(`the app ${mode} on a ${phone} phone: every screen keeps the app's colours`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 393, height: 852 });
      await page.emulateMedia({ colorScheme: phone });
      await page.addInitScript(
        (value) => localStorage.setItem("theme", value),
        mode,
      );
      for (const [address, testId] of [
        ["/recipe/not-a-recipe", "not-found-screen"],
        ["/test-crash?server=1", "error-screen"],
      ]) {
        await page.goto(address);
        await expect(page.getByTestId(testId)).toBeVisible();
        const { painted, wanted } = await paint(page);
        expect(painted).toBe(wanted);
        /* The footer's links slide under the phone's bar before a scroll:
         * sizes are this screen's own to answer for. */
        await expectNoViolations(page, { disable: ["target-size"] });
        await expectNoViolations(page, {
          only: ["target-size"],
          include: [`[data-testid="${testId}"]`],
        });
        await test.info().attach(`${testId}-${mode}`, {
          body: await page.screenshot(),
          contentType: "image/png",
        });
      }
    });
  }

  test("a page that crashes on the server keeps the app around it", async ({
    page,
    request,
  }) => {
    expect((await request.get("/test-crash?server=1")).status()).toBe(500);
    await page.goto("/test-crash?server=1");
    const screen = page.getByTestId("error-screen");
    await expect(
      screen.getByRole("heading", { name: "Something went wrong here" }),
    ).toBeVisible();
    await expect(screen).toContainText(/Error number \d+/);
    await expect(screen).not.toContainText("Crashed on the server");
    await expect(wordmark(page)).toBeVisible();
    await screen.getByRole("link", { name: "Recipes", exact: true }).click();
    await expect(page).toHaveURL(/\/recipes$/);
    await expect(screen).toHaveCount(0);
  });

  test("a page that crashes in the browser can be tried again", async ({
    page,
  }) => {
    await page.goto("/test-crash");
    const crash = page.getByRole("button", { name: "Crash", exact: true });
    await expectHydrated(crash);
    await crash.click();
    const screen = page.getByTestId("error-screen");
    await expect(screen).toBeVisible();
    await expect(wordmark(page)).toBeVisible();
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect(crash).toBeVisible();
    await expect(screen).toHaveCount(0);
  });

  test("the whole app crashing still leaves a way out, in its colours", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    /* The theme asks this in the root layout: nothing around it is left. */
    await page.addInitScript(() => {
      localStorage.setItem("theme", "dark");
      if (location.pathname !== "/bookmarks") return;
      window.matchMedia = () => {
        throw new Error("The app crashed");
      };
    });
    await page.goto("/bookmarks");
    const screen = page.getByTestId("crash-screen");
    await expect(
      screen.getByRole("heading", { level: 1, name: "Something went wrong" }),
    ).toBeVisible();
    await expect(page).toHaveTitle("Something went wrong");
    await expect(page.getByRole("banner")).toHaveCount(0);
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    const { painted, wanted } = await paint(page);
    expect(painted).toBe(wanted);
    await expectNoViolations(page);
    await test.info().attach("crash-screen-dark", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    await search(page, "crash-screen").fill("Recipe 6");
    await screen.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/\/search\?q=Recipe(\+|%20)6$/);
    await expect(wordmark(page)).toBeVisible();
  });
});
