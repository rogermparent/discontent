import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { asApp, shellReady, tabs } from "../support/appWindow";
import { expectHydrated } from "../support/hydration";

/*
 * 70j: middle-button scrolling in the installed app
 * (`common/autoscroll/`). Which area moves and how fast is
 * `test/autoscroll.test.ts`'s; this is the gesture, on real layout.
 */

/* "Desktop Chrome" says it is Windows, where Chrome does this itself. */
const LINUX =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const WINDOWS = LINUX.replace("X11; Linux x86_64", "Windows NT 10.0; Win64");

const pane = (page: Page) => page.locator("[data-autoscroll]");
const marker = (page: Page) => pane(page).locator("svg");
const pageY = (page: Page) => page.evaluate(() => window.scrollY);
const at = (page: Page, id: string) =>
  page.evaluate((name) => {
    const el = document.getElementById(name)!;
    return { x: el.scrollLeft, y: el.scrollTop };
  }, id);

/**
 * The home page with a tall block of our own over it, under the header: open
 * ground to press on, a sideways row, a panel, a link and a field, each in a known place.
 */
async function open(page: Page, { app = true } = {}) {
  await page.goto(app ? "/" : "/?tab");
  if (app) await shellReady(page);
  else await expectHydrated(page.getByRole("banner").getByRole("link").first());
  await page.evaluate(() => {
    const block = document.createElement("div");
    block.innerHTML = `
      <div id="ground" style="height:4000px"></div>
      <div id="row" style="position:absolute;left:20px;top:200px;width:300px;height:80px;overflow-x:auto">
        <div style="width:3000px;height:60px"></div></div>
      <div id="panel" style="position:absolute;left:20px;top:320px;width:300px;height:120px;overflow-y:auto">
        <div style="height:220px"></div></div>
      <a id="link" href="/drinks" style="position:absolute;left:400px;top:200px;width:300px;height:80px">Somewhere</a>
      <input id="field" value="kept" style="position:absolute;left:400px;top:320px;width:300px;height:40px">`;
    block.style.cssText =
      "position:absolute;left:0;right:0;top:0;z-index:30;background:Canvas";
    document.body.append(block);
  });
}

async function middle(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.click(x, y, { button: "middle" });
}

/** It has stopped: the same place a few frames apart. */
async function still(page: Page) {
  const read = () =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          let frames = 5;
          const next = () =>
            frames-- ? requestAnimationFrame(next) : done(window.scrollY);
          next();
        }),
    );
  expect(await read()).toBe(await read());
}

test.beforeEach(async ({ resetData }) => {
  await resetData("three-recipes");
});

test.describe("70j: the middle button scrolls", () => {
  test.use({ userAgent: LINUX, viewport: { width: 1000, height: 600 } });

  test("a click starts it, the pointer steers it, and a press ends it and does nothing else", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page);
    await middle(page, 550, 130);
    await expect(marker(page)).toBeVisible();
    /* Near the press, nothing moves. */
    await page.mouse.move(550, 110);
    await still(page);
    expect(await pageY(page)).toBe(0);

    await page.mouse.move(550, 400);
    await expect.poll(() => pageY(page)).toBeGreaterThan(300);
    const down = await pageY(page);
    await page.mouse.move(550, 5);
    await expect.poll(() => pageY(page)).toBeLessThan(down);

    /* The end is a click on the link that has come under the pointer. */
    await page.mouse.move(550, 130);
    await page.evaluate(() => {
      document.getElementById("link")!.style.cssText =
        "position:fixed;inset:0;z-index:200";
    });
    await page.mouse.click(550, 130);
    await expect(pane(page)).toHaveCount(0);
    await still(page);
    await middle(page, 550, 130);
    /* That middle click was the link's: a tab opened behind. */
    await expect(tabs(page)).toHaveCount(2);
    await expect(page).toHaveURL(/\/$/);
  });

  test("press, drag and let go; Escape, the wheel and a key end it too", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page);
    await page.mouse.move(550, 130);
    await page.mouse.down({ button: "middle" });
    await expect(marker(page)).toBeVisible();
    await page.mouse.move(550, 350);
    await expect.poll(() => pageY(page)).toBeGreaterThan(50);
    await page.mouse.up({ button: "middle" });
    await expect(pane(page)).toHaveCount(0);
    await still(page);

    for (const end of [
      () => page.keyboard.press("Escape"),
      () => page.keyboard.press("j"),
      () => page.mouse.wheel(0, 1),
    ]) {
      /* Back to the top: the link has scrolled up under the pointer. */
      await page.evaluate(() => window.scrollTo(0, 0));
      await middle(page, 550, 130);
      await expect(marker(page)).toBeVisible();
      await end();
      await expect(pane(page)).toHaveCount(0);
    }
  });

  test("a sideways row goes sideways and lets the page go down", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page);
    await middle(page, 100, 230);
    await page.mouse.move(400, 235);
    await expect
      .poll(async () => (await at(page, "row")).x)
      .toBeGreaterThan(50);
    expect(await pageY(page)).toBe(0);
    await page.mouse.move(110, 500);
    await expect.poll(() => pageY(page)).toBeGreaterThan(50);
    await page.keyboard.press("Escape");
  });

  test("a panel goes to its end and stops; setting off again moves the page", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page);
    await middle(page, 100, 340);
    await page.mouse.move(100, 560);
    await expect
      .poll(async () => (await at(page, "panel")).y)
      .toBeGreaterThan(98);
    await still(page);
    expect(await pageY(page)).toBe(0);
    await page.mouse.move(100, 342);
    await still(page);
    await page.mouse.move(100, 560);
    await expect.poll(() => pageY(page)).toBeGreaterThan(50);
    await page.keyboard.press("Escape");
  });

  test("a link still opens its tab, and dragging off from one scrolls", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page);
    await middle(page, 450, 220);
    await expect(tabs(page)).toHaveCount(2);
    await expect(pane(page)).toHaveCount(0);

    await page.mouse.move(450, 220);
    await page.mouse.down({ button: "middle" });
    await expect(pane(page)).toHaveCount(0);
    await page.mouse.move(450, 262);
    await expect(marker(page)).toBeVisible();
    /* Let go still over the link. */
    await page.mouse.up({ button: "middle" });
    await expect(pane(page)).toHaveCount(0);
    await still(page);
    await expect(tabs(page)).toHaveCount(2);

    /* And a middle click on a tab still closes it. */
    await tabs(page).last().click({ button: "middle" });
    await expect(tabs(page)).toHaveCount(1);
    await expect(pane(page)).toHaveCount(0);
  });

  test("a text field is the browser's, and nothing is pasted into one you were in", async ({
    page,
    context,
  }) => {
    await asApp(context);
    await open(page);
    await middle(page, 450, 340);
    await expect(pane(page)).toHaveCount(0);

    await page.locator("#field").focus();
    await middle(page, 550, 130);
    await expect(marker(page)).toBeVisible();
    /* Linux pastes the selection where the caret is as the button comes up. */
    const pasted = await page.evaluate(() =>
      document
        .getElementById("field")!
        .dispatchEvent(
          new ClipboardEvent("paste", { bubbles: true, cancelable: true }),
        ),
    );
    expect(pasted).toBe(false);
    await expect(page.locator("#field")).toBeFocused();
    await expect(page.locator("#field")).toHaveValue("kept");
  });

  test("a browser tab is left alone", async ({ page, context }) => {
    await asApp(context);
    await open(page, { app: false });
    await middle(page, 550, 130);
    await still(page);
    await expect(pane(page)).toHaveCount(0);
  });
});

test.describe("70j: on Windows", () => {
  test.use({ userAgent: WINDOWS });

  test("the browser's own is left to it", async ({ page, context }) => {
    await asApp(context);
    await open(page);
    await middle(page, 550, 130);
    await still(page);
    await expect(pane(page)).toHaveCount(0);
  });
});
