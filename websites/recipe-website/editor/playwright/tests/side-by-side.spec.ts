import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { signIn } from "../support/helpers";
import {
  asApp,
  linkMenu,
  menuRow,
  shellReady,
  tab,
  tabs,
} from "../support/appWindow";
import { expectPageFits } from "../support/pageWidth";

/*
 * A plan and a recipe side by side (`docs/side-by-side.md`). What opens where is
 * `test/sideBySide.test.tsx`'s; here is what needs a browser: the two halves,
 * the width each is laid out for, the line between them, and a reload.
 */

const PLAN = "/group/week-of-may-4";

async function open(context: BrowserContext, page: Page, path: string) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await asApp(context);
  await page.goto(path);
  await shellReady(page);
}

const toggle = (page: Page) =>
  page.getByTestId("tab-strip").getByRole("button", { name: "Side by side" });
const beside = (page: Page) => page.getByTestId("beside");
const heading = (page: Page, name: string) =>
  beside(page).getByRole("heading", { level: 1, name });
const inPlan = (page: Page, name: string) =>
  page.getByRole("main").getByRole("link", { name }).first();
/** The left edge of the page beside, and the right one of the page in front. */
const edges = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    return [
      Math.round(box("[data-page-slot]").right),
      Math.round(box("[data-beside]").left),
    ];
  });

test.beforeEach(async ({ resetData }) => {
  await resetData("three-recipes-groups");
});

test("a plan's recipes open beside it, and the line between them moves", async ({
  page,
  context,
}) => {
  await open(context, page, PLAN);
  await toggle(page).click();
  await expect(beside(page)).toContainText("Pick a recipe on the left");
  await expect.poll(() => edges(page)).toEqual([640, 640]);

  await inPlan(page, "First Recipe").click();
  await expect(heading(page, "First Recipe")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${PLAN}$`));
  await expect(
    page.getByRole("main").getByRole("heading", { name: "Week of May 4" }),
  ).toBeVisible();
  await expectPageFits(page, "a plan with a recipe beside it");
  await expectNoViolations(page);

  const line = page.getByRole("separator", {
    name: "Width of the page beside",
  });
  await line.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => edges(page)).toEqual([576, 576]);
  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, 500);
  await page.mouse.down();
  await page.mouse.move(800, 500, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.abs((await edges(page))[1] - 800))
    .toBeLessThan(9);

  /* Both are there after a restart, as they were. */
  await page.reload();
  await shellReady(page);
  await expect(heading(page, "First Recipe")).toBeVisible();
  await expect
    .poll(async () => Math.abs((await edges(page))[1] - 800))
    .toBeLessThan(9);

  await beside(page)
    .getByRole("button", { name: "Close the page beside" })
    .click();
  await expect(beside(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
  await inPlan(page, "Second Recipe").click();
  await expect(page).toHaveURL(/\/recipe\/second-recipe$/);
});

test("each half is laid out by its own width, and cooks for itself", async ({
  page,
  context,
}) => {
  await open(context, page, PLAN);
  await toggle(page).click();
  await inPlan(page, "First Recipe").click();
  await expect(heading(page, "First Recipe")).toBeVisible();
  await beside(page).getByRole("button", { name: "Cook view" }).click();
  const cook = page.getByTestId("focus-view");
  await expect(cook).toBeVisible();
  const frame = (await beside(page).boundingBox())!;
  const over = (await cook.boundingBox())!;
  expect(over.x).toBeGreaterThanOrEqual(frame.x);
  expect(over.width).toBeLessThanOrEqual(frame.width);
  /* The plan is still there to use. */
  await inPlan(page, "Second Recipe").click();
  await expect(heading(page, "Second Recipe")).toBeVisible();
  await expect(cook).toHaveCount(0);
  await beside(page)
    .getByRole("button", { name: "Back to the one before" })
    .click();
  await expect(heading(page, "First Recipe")).toBeVisible();
});

test("a recipe's plans open beside it, the two swap, and a tab has its own", async ({
  page,
  context,
}) => {
  await open(context, page, "/recipe/first-recipe");
  await toggle(page).click();
  await beside(page)
    .getByRole("link", { name: "Week of May 4" })
    .first()
    .click();
  await expect(heading(page, "Week of May 4")).toBeVisible();
  await expectNoViolations(page);
  await beside(page).getByRole("button", { name: "Swap sides" }).click();
  await expect(page).toHaveURL(new RegExp(`${PLAN}$`));
  await expect(heading(page, "First Recipe")).toBeVisible();

  /* Any other page is alone, and Back finds the two. */
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Drinks", exact: true })
    .click();
  await expect(page).toHaveURL(/\/drinks$/);
  await expect(beside(page)).toHaveCount(0);
  await expect(toggle(page)).toHaveCount(0);
  await page.goBack();
  await expect(heading(page, "First Recipe")).toBeVisible();

  await inPlan(page, "Second Recipe").click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(2);
  await tab(page, /^Second Recipe/).click();
  await expect(page).toHaveURL(/\/recipe\/second-recipe$/);
  await expect(beside(page)).toHaveCount(0);
});

test("a link's menu opens it there, and a narrow window has one page", async ({
  page,
  context,
}) => {
  await open(context, page, PLAN);
  await inPlan(page, "First Recipe").click({ button: "right" });
  await expect(linkMenu(page)).toBeVisible();
  await menuRow(page, "Open side by side").click();
  await expect(heading(page, "First Recipe")).toBeVisible();
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(beside(page)).toHaveCount(0);
  await expectPageFits(page, "a plan alone in a narrow window");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(heading(page, "First Recipe")).toBeVisible();
});

test("printing prints the half it was asked from, and that alone", async ({
  page,
  context,
}) => {
  await open(context, page, PLAN);
  await toggle(page).click();
  await inPlan(page, "First Recipe").click();
  await expect(heading(page, "First Recipe")).toBeVisible();
  const plan = page
    .locator("[data-page-slot]")
    .getByRole("heading", { name: "Week of May 4" });
  await page.emulateMedia({ media: "print" });
  await expect(plan).toBeVisible();
  await expect(beside(page)).toBeHidden();

  await page.emulateMedia({ media: "screen" });
  await heading(page, "First Recipe").click();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(heading(page, "First Recipe")).toBeVisible();
  await expect(plan).toBeHidden();
  await expectPageFits(page, "the page beside, on paper");
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(plan).toBeVisible();
});

test("a tick on the plan beside is in Made it, and on the plan's own page", async ({
  page,
  context,
  initializeContentGit,
}) => {
  await initializeContentGit();
  await page.goto("/");
  await signIn(page);
  await open(context, page, "/recipe/first-recipe");
  await toggle(page).click();
  await beside(page)
    .getByRole("link", { name: "Week of May 4" })
    .first()
    .click();
  await expect(heading(page, "Week of May 4")).toBeVisible();
  await beside(page).getByRole("button", { name: "Cook", exact: true }).click();
  await expect(beside(page)).toContainText("ticks go in your Made it log");
  await beside(page)
    .getByRole("button", { name: "Mark First Recipe made" })
    .click();
  const unmark = { name: "Unmark First Recipe" };
  await expect(beside(page).getByRole("button", unmark)).toBeVisible();
  await expect(beside(page).getByTestId("plan-tick-said")).toBeEmpty();

  /* On no device alone: a browser that never saw it has it from the log. */
  await expect
    .poll(async () => {
      await page.evaluate(() =>
        localStorage.removeItem("plan-made:week-of-may-4"),
      );
      await page.goto(`${PLAN}?mode=cook`);
      return page.getByRole("main").getByRole("button", unmark).count();
    })
    .toBeGreaterThan(0);
});
