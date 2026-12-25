import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";
import { snapshotPage } from "../support/visual";

/*
 * Several dishes on the go in the cook view, the strip on every other page,
 * and a timer for anything (docs/cooking-now.md). What goes on the list and
 * comes off it is `test/cookingNow.test.tsx`'s; here it is the pages, with
 * the router between them.
 */

const DISHES = [
  {
    name: "Prime Rib",
    slug: "now-prime-rib",
    ingredients: ["1 rib roast", "2 tablespoons salt"],
    instructions: [
      { text: "Rub the roast with the salt." },
      { text: "Roast for 40 minutes." },
      { text: "Rest it under foil." },
    ],
  },
  {
    name: "Pan Gravy",
    slug: "now-pan-gravy",
    ingredients: ["2 cups stock"],
    instructions: [
      { text: "Pour the stock into the pan." },
      { text: "Simmer for 10 minutes." },
      { text: "Strain it." },
    ],
  },
];
const [RIB, GRAVY] = DISHES;

async function writeDishes(request: APIRequestContext, token: string) {
  for (const data of DISHES) {
    const made = await request.post("/api/recipes", {
      headers: { authorization: `Bearer ${token}` },
      data,
    });
    expect(made.status()).toBe(201);
  }
}

const cookView = (page: Page, { name }: { name: string }) =>
  page.getByRole("dialog", { name: `Cook view: ${name}` });
const dishes = (page: Page) =>
  page.getByRole("navigation", { name: "Dishes on the go" });
const strip = (page: Page) =>
  page.getByRole("navigation", { name: "Cooking now" });
/** The timers' rows: a cook view's own, or the page's (which lies under it). */
const tray = (within: Page | Locator) =>
  within.getByRole("region", { name: "Timers" });
/** A countdown a few seconds in: "39:58". */
const about = (minutes: number) =>
  new RegExp(`(${minutes}:00|${minutes - 1}:[345]\\d)`);

/** Both on the go: the rib roasting (on the fake clock, from `at` exactly),
 * the gravy open at its second step. */
async function cookBoth(page: Page, at?: Date) {
  await page.goto(`/recipe/${RIB.slug}?scale=2&cook=1`);
  const rib = cookView(page, RIB);
  await rib.getByTestId("cook-done").click();
  if (at) await page.clock.pauseAt(at);
  await rib.getByRole("button", { name: "Start timer: 40 minutes" }).click();
  if (at) await page.clock.resume();
  await rib.getByRole("button", { name: "Close cook view" }).click();
  await goHome(page);
  await page
    .getByRole("main")
    .getByRole("link", { name: GRAVY.name })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/recipe/${GRAVY.slug}$`));
  await page.getByRole("button", { name: "Cook view" }).click();
  await cookView(page, GRAVY).getByTestId("cook-done").click();
}

/** By a link: a load of its own would lose a browser tab's timers. */
async function goHome(page: Page) {
  await page.getByRole("banner").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/$/);
}

test.beforeEach(async ({ resetData, request, createApiToken }) => {
  await resetData("two-pages");
  await writeDishes(request, await createApiToken());
});

test("one tap goes between dishes, each at its own step, scale and timer", async ({
  page,
}) => {
  await cookBoth(page);
  const gravy = cookView(page, GRAVY);
  await expect(dishes(page).locator("[aria-current]")).toHaveText(
    "Pan Gravystep 2 of 3",
  );
  const toRib = dishes(page).getByRole("link", { name: /Prime Rib/ });
  await expect(toRib).toHaveText(about(40));
  /* On its chip, so not a row as well. */
  await expect(tray(gravy)).toHaveCount(0);
  await gravy.getByRole("button", { name: "Start timer: 10 minutes" }).click();
  await expect(tray(gravy).getByRole("timer")).toHaveText(about(10));

  await toRib.click();
  const rib = cookView(page, RIB);
  await expect(rib.getByTestId("cook-progress")).toHaveText("Step 2 of 3");
  await expect(rib.getByLabel("Multiply")).toHaveValue("2");
  await expect(tray(rib).getByRole("timer")).toHaveText(about(40));
  const toGravy = dishes(page).getByRole("link", { name: /Pan Gravy/ });
  await expect(toGravy).toHaveText(about(10));
  await toGravy.click();
  await expect(gravy.getByTestId("cook-progress")).toHaveText("Step 2 of 3");

  /* The last step done, it is no dish any more; the other still is. */
  await gravy.getByTestId("cook-done").click();
  await gravy.getByTestId("cook-done").click();
  await expect(dishes(page).locator("[aria-current]")).toHaveText(
    "Pan Gravylast step done",
  );
  await gravy.getByRole("button", { name: "Close cook view" }).click();
  await expect(strip(page).getByRole("link")).toHaveText(/^Prime Rib/);
  await goHome(page);
  await expect(strip(page).getByRole("link")).toHaveText(
    /^Prime Ribstep 2 of 3Step 2/,
  );
});

test("the strip leads back to the stove, and comes off by hand", async ({
  page,
}) => {
  await cookBoth(page);
  await page.keyboard.press("Escape");
  await goHome(page);
  await expect(strip(page)).toContainText("step 2 of 3 · 1 more dish");
  await expect(strip(page)).toContainText(about(40));
  await expect(tray(page)).toHaveCount(0);
  await strip(page).getByRole("link").click();
  await expect(cookView(page, RIB)).toBeVisible();
  await expect(page).toHaveURL(/scale=2/);

  await page.keyboard.press("Escape");
  await goHome(page);
  await page.getByRole("button", { name: "Done cooking Prime Rib" }).click();
  /* Its timer runs on, with a row of its own now. */
  await expect(tray(page).getByRole("timer")).toHaveText(about(40));
  await expect(strip(page)).toContainText("Pan Gravy");
  await page.getByRole("button", { name: "Done cooking Pan Gravy" }).click();
  await expect(strip(page)).toHaveCount(0);
  await page.reload();
  await expectHydrated(page.getByRole("button", { name: /^Search \d+/ }));
  await expect(strip(page)).toHaveCount(0);
});

test("a timer for anything: from search, with more time when it rings", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-24T17:00:00Z") });
  await page.goto("/drinks");
  await expectHydrated(page.getByRole("button", { name: /^Search \d+/ }));
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search recipes or jump/).fill("new timer");
  await page.getByRole("option", { name: "New timer" }).click();
  const sheet = page.getByRole("dialog", { name: "New timer" });
  await sheet.getByLabel("What is it for?").fill("Dinner Rolls");
  await sheet.getByRole("button", { name: "20 minutes" }).click();
  await sheet.getByRole("textbox", { name: "Minutes" }).fill("18");
  await sheet.getByRole("button", { name: "Start 18 minutes" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(
    tray(page).getByRole("timer", { name: /^Dinner Rolls:/ }),
  ).toHaveText(about(18));

  await page.clock.fastForward("18:14");
  const row = page.locator("[data-timer-ringing]");
  await expect(row.getByRole("timer")).toHaveText(/^Done 0:1\d ago$/);
  await row.getByRole("button", { name: "+5 min, Dinner Rolls" }).click();
  await expect(row).toHaveCount(0);
  await expect(tray(page).getByRole("timer")).toHaveText(about(5));
  await page.getByRole("button", { name: "Add time to Dinner Rolls" }).click();
  await page.getByRole("button", { name: "+1 min, Dinner Rolls" }).click();
  await expect(tray(page).getByRole("timer")).toHaveText(about(6));
});

for (const mode of ["light", "dark"] as const) {
  test(`the row, the strip and the sheet stay WCAG 2.2 AA in ${mode} mode`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
    await cookBoth(page);
    await expectMode(page, mode);
    const gravy = cookView(page, GRAVY);
    await expect(dishes(page)).toBeVisible();
    await expectNoViolations(page);
    await gravy.getByRole("button", { name: "New timer" }).click();
    const sheet = page.getByRole("dialog", { name: "New timer" });
    await expect(sheet).toBeVisible();
    await expectNoViolations(page);
    await sheet.getByRole("button", { name: "Start 15 minutes" }).click();
    /* Focus goes back into the cook view. */
    await expect(
      gravy.getByRole("button", { name: "New timer" }),
    ).toBeFocused();
    await gravy.getByRole("button", { name: "Add time to Timer" }).click();
    await expectNoViolations(page);
    await page.keyboard.press("Escape");
    await expect(gravy).toHaveCount(0);
    await goHome(page);
    await expect(strip(page)).toBeVisible();
    await expectNoViolations(page);
  });
}

test("on a phone: clear of the tab bar, the sheet and the row in view @mobile", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-24T17:00:00Z") });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await cookBoth(page, new Date("2026-12-24T17:10:00Z"));
  const gravy = cookView(page, GRAVY);
  const wide = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  await page.clock.pauseAt(new Date("2026-12-24T17:12:00Z"));
  await expect(dishes(page)).toBeVisible();
  await expect(dishes(page)).toContainText("38:00 left");
  await snapshotPage(page, "cooking-now-cook-view.png", { fullPage: false });

  await gravy.getByRole("button", { name: "New timer" }).click();
  const sheet = page.getByRole("dialog", { name: "New timer" });
  await expect(sheet.getByRole("button", { name: /^Start/ })).toBeInViewport({
    ratio: 1,
  });
  await sheet.getByLabel("What is it for?").fill("Dinner Rolls");
  await snapshotPage(page, "cooking-now-new-timer.png", { fullPage: false });
  await sheet.getByRole("button", { name: "Start 15 minutes" }).click();
  await gravy.getByRole("button", { name: "Close cook view" }).click();
  await page
    .getByTestId("phone-tab-bar")
    .getByRole("link", { name: "Drinks" })
    .click();
  await expect(page).toHaveURL(/\/drinks$/);

  await expect(strip(page)).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(0);
  const box = async (of: ReturnType<typeof strip>) => (await of.boundingBox())!;
  const bar = await box(page.getByTestId("phone-tab-bar"));
  const lead = await box(strip(page));
  const rows = await box(tray(page));
  expect(lead.y + lead.height).toBeLessThanOrEqual(bar.y);
  expect(rows.y + rows.height).toBeLessThanOrEqual(lead.y);
  await snapshotPage(page, "cooking-now-strip.png", { fullPage: false });

  /* The page's end is above it too, not under it. */
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const footer = await box(page.getByRole("contentinfo"));
  expect(footer.y + footer.height).toBeLessThanOrEqual(rows.y + 1);
});
