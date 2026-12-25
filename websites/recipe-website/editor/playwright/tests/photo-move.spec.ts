import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { asApp, shellReady } from "../support/appWindow";
import { expectHydrated } from "../support/hydration";

/*
 * A recipe's photo moves from its card into the page and back
 * (`common/photoMove/photoMove.ts`, `docs/photo-move.md`). Each move is
 * recorded as it starts: where from, where to, and where the page was.
 */

type Box = { left: number; top: number; width: number; height: number };
type Move = { into: string; from: Box; to: Box; path: string; y: number };
type Recorder = { moves: Move[] };

/** `two-pages`' Recipe 6 has the one photo. */
const PHOTO = "/recipe/recipe-6";

test.beforeEach(async ({ page, resetData }) => {
  await resetData("two-pages");
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.addInitScript(() => {
    const moves: Move[] = [];
    Object.assign(window, { moves });
    new MutationObserver((records) => {
      for (const layer of records.flatMap(({ addedNodes }) => [
        ...addedNodes,
      ])) {
        if (!(layer instanceof HTMLElement)) continue;
        const into = layer.dataset.photoMove;
        const flight = layer.querySelector("img")?.getAnimations()[0];
        if (!into || !flight) continue;
        const [from, to] = (flight.effect as KeyframeEffect).getKeyframes();
        const box = (frame: ComputedKeyframe) => ({
          left: parseFloat(String(frame.left)) - window.scrollX,
          top: parseFloat(String(frame.top)) - window.scrollY,
          width: parseFloat(String(frame.width)),
          height: parseFloat(String(frame.height)),
        });
        moves.push({
          into,
          from: box(from),
          to: box(to),
          path: location.pathname,
          y: Math.round(window.scrollY),
        });
      }
    }).observe(document, { childList: true, subtree: true });
  });
});

const moves = (page: Page) =>
  page.evaluate(() => (window as unknown as Recorder).moves);
const layer = (page: Page) => page.locator("[data-photo-move]");
const scrolled = (page: Page) =>
  page.evaluate(() => Math.round(window.scrollY));
const card = (page: Page) =>
  page.getByTestId("recipe-list").locator(`a[href="${PHOTO}"]`);
const photo = (page: Page) =>
  page.getByRole("img", { name: "Photo of Recipe 6" });

/** Where the card's picture shows: its frame. */
const cardBox = (page: Page): Promise<Box> =>
  card(page)
    .locator("img")
    .evaluate((img) => {
      const { left, top, width, height } =
        img.parentElement!.getBoundingClientRect();
      return { left, top, width, height };
    });
const photoBox = (page: Page): Promise<Box> =>
  photo(page).evaluate((img) => {
    const { left, top, width, height } = img.getBoundingClientRect();
    return { left, top, width, height };
  });

function expectSameBox(a: Box, b: Box) {
  for (const side of ["left", "top", "width", "height"] as const) {
    expect(Math.abs(a[side] - b[side]), side).toBeLessThanOrEqual(1.5);
  }
}

/** The list, scrolled a little, its card's picture there. */
async function openList(page: Page, y = 60) {
  await page.goto("/recipes");
  await expectHydrated(card(page));
  await expect
    .poll(() =>
      card(page)
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.evaluate((to) => window.scrollTo(0, to), y);
  await expect.poll(() => scrolled(page)).toBe(y);
}

/** A click where the page is: Playwright's own may scroll to its target. */
const follow = (page: Page, how: MouseEventInit = {}) =>
  card(page).dispatchEvent("click", {
    bubbles: true,
    cancelable: true,
    ...how,
  });

test("the photo grows into the page, and Back shrinks it into its card", async ({
  page,
}) => {
  await openList(page);
  const from = await cardBox(page);
  await follow(page);
  await expect(page).toHaveURL(new RegExp(`${PHOTO}$`));
  await expect.poll(async () => (await moves(page)).length).toBe(1);
  await expect(layer(page)).toHaveCount(0);
  const [opening] = await moves(page);
  expect(opening).toMatchObject({ into: "page", path: PHOTO, y: 0 });
  expectSameBox(opening.from, from);
  expectSameBox(opening.to, await photoBox(page));
  await expect(photo(page)).toHaveCSS("opacity", "1");

  await page.goBack();
  await expect(page).toHaveURL(/\/recipes$/);
  await expect.poll(async () => (await moves(page)).length).toBe(2);
  await expect(layer(page)).toHaveCount(0);
  const closing = (await moves(page))[1];
  expect(closing).toMatchObject({ into: "card", path: "/recipes", y: 60 });
  expectSameBox(closing.from, opening.to);
  expectSameBox(closing.to, from);
  /* The page is where it was, and stays there. */
  expect(await scrolled(page)).toBe(60);
  expectSameBox(await cardBox(page), from);

  /* Forward is opening it again. */
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`${PHOTO}$`));
  await expect.poll(async () => (await moves(page)).length).toBe(3);
  expect((await moves(page))[2]).toMatchObject({ into: "page", path: PHOTO });
});

test("in the installed app, its scroll comes back with it", async ({
  page,
  context,
}) => {
  await asApp(context);
  await openList(page);
  await shellReady(page);
  const from = await cardBox(page);
  await follow(page);
  await expect(page).toHaveURL(new RegExp(`${PHOTO}$`));
  await expect.poll(async () => (await moves(page)).length).toBe(1);
  await expect(layer(page)).toHaveCount(0);
  await page
    .getByTestId("tab-strip")
    .getByRole("button", { name: /^Back to / })
    .click();
  await expect(page).toHaveURL(/\/recipes$/);
  await expect.poll(async () => (await moves(page)).length).toBe(2);
  const closing = (await moves(page))[1];
  expect(closing).toMatchObject({ into: "card", y: 60 });
  expectSameBox(closing.to, from);
  await expect.poll(() => scrolled(page)).toBe(60);
});

test("from a search and back to it, whose cards the browser draws", async ({
  page,
}) => {
  await page.goto("/search?q=%22Recipe%206%22");
  const found = page
    .locator(`a[href="${PHOTO}"]`)
    .filter({ has: page.locator("img") })
    .first();
  await expectHydrated(found);
  await expect
    .poll(() =>
      found
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await found.dispatchEvent("click", { bubbles: true, cancelable: true });
  await expect(page).toHaveURL(new RegExp(`${PHOTO}$`));
  await expect.poll(async () => (await moves(page)).length).toBe(1);
  await expect(layer(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/search\?q=/);
  await expect.poll(async () => (await moves(page)).length).toBe(2);
  const [opening, closing] = await moves(page);
  expect(closing).toMatchObject({ into: "card", path: "/search" });
  expectSameBox(closing.to, opening.from);
});

test("a photo that is slow to load holds nothing up", async ({ page }) => {
  await openList(page);
  const shown = await card(page)
    .locator("img")
    .evaluate((img: HTMLImageElement) => img.currentSrc);
  let send = () => {};
  const held = new Promise<void>((resolve) => (send = resolve));
  let asked = 0;
  await page.route("**/image/uploads/recipe/recipe-6/**", async (route) => {
    if (route.request().url() !== shown) {
      asked += 1;
      await held;
    }
    await route.continue();
  });

  await follow(page);
  /* The page is there and takes a press; the card's picture stands in. */
  await expect(
    page.getByRole("heading", { level: 1, name: "Recipe 6" }),
  ).toBeVisible();
  await expect(layer(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Cook view" }).click();
  await expect(
    page.getByRole("dialog", { name: "Cook view: Recipe 6" }),
  ).toBeVisible();
  expect(asked).toBeGreaterThan(0);

  send();
  await expect(layer(page)).toHaveCount(0);
  await expect
    .poll(() => photo(page).evaluate((img: HTMLImageElement) => img.complete))
    .toBe(true);
});

test("Back before the photo has loaded takes the card's picture back", async ({
  page,
}) => {
  await openList(page);
  const from = await cardBox(page);
  const shown = await card(page)
    .locator("img")
    .evaluate((img: HTMLImageElement) => img.currentSrc);
  let send = () => {};
  const held = new Promise<void>((resolve) => (send = resolve));
  await page.route("**/image/uploads/recipe/recipe-6/**", async (route) => {
    if (route.request().url() !== shown) await held;
    await route.continue().catch(() => undefined);
  });
  await follow(page);
  await expect(page).toHaveURL(new RegExp(`${PHOTO}$`));
  await expect.poll(async () => (await moves(page)).length).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/recipes$/);
  await expect.poll(async () => (await moves(page)).length).toBe(2);
  const closing = (await moves(page))[1];
  expect(closing).toMatchObject({ into: "card", y: 60 });
  expectSameBox(closing.to, from);
  await expect(layer(page)).toHaveCount(0);
  send();
});

test("nothing moves for someone who asks for less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openList(page);
  await follow(page);
  await expect(photo(page)).toBeVisible();
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await expect.poll(() => scrolled(page)).toBe(60);
  await page.waitForTimeout(500);
  expect(await moves(page)).toEqual([]);
});

test("nothing moves from a recipe scrolled past its photo", async ({
  page,
}) => {
  await openList(page);
  await follow(page);
  await expect.poll(async () => (await moves(page)).length).toBe(1);
  await expect(layer(page)).toHaveCount(0);
  await page.evaluate(() => {
    document.body.style.minHeight = "3000px";
    window.scrollTo(0, 900);
  });
  await expect.poll(() => scrolled(page)).toBe(900);
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await expect.poll(() => scrolled(page)).toBe(60);
  await page.waitForTimeout(500);
  expect(await moves(page)).toHaveLength(1);
});
