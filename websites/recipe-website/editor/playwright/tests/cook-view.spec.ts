import { test, expect, type Page } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { pressPhoneBack } from "../support/phoneBack";
import { snapshotPage } from "../support/visual";
import { expectMode, expectNoViolations } from "../support/a11y";

/*
 * The cook view one step at a time, and timer buttons in step text (42c2,
 * canvas B's cook view and C's timers).
 *
 * The recipe is written through the API so no shared fixture's counts move.
 * The timer tests run on Playwright's fake clock (`page.clock`): the timers
 * keep end times and read `Date.now()`, so fast-forwarding the clock is
 * exactly a kitchen's worth of waiting.
 */

const SLUG = "cook-view-pie";
const NAME = "Cook-View Pie";

async function writePie(
  request: import("@playwright/test").APIRequestContext,
  token: string,
) {
  const response = await request.post("/api/recipes", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      name: NAME,
      slug: SLUG,
      ingredients: [
        { ingredient: "For the crust:", type: "heading" },
        "1 1/4 cups all-purpose flour",
        "1/2 teaspoon salt",
        "1/2 cup cold unsalted butter, cubed",
        { ingredient: "For the filling:", type: "heading" },
        "3 large eggs",
        "1 cup packed brown sugar",
        "1/4 teaspoon salt",
      ],
      instructions: [
        {
          name: "Crust",
          instructions: [
            {
              text: "Whisk the flour and salt. Cut in the butter. Chill for 30 minutes.",
            },
            { text: "Roll it out on a floured counter." },
          ],
        },
        {
          name: "Filling",
          instructions: [{ text: "Whisk the eggs, brown sugar and salt." }],
        },
        {
          text: "Bake for 50 minutes. After 25 minutes, cover the edges with foil.",
        },
      ],
    },
  });
  expect(response.status()).toBe(201);
}

/*
 * A countdown read on the installed clock: time still flows between a
 * `fastForward` and the read, and the display rounds up, so "15:00" may
 * already say "14:59" — allow two seconds. `whole: false` matches it at
 * the end of a longer text (the running button's "50 minutes · 40:00").
 */
function countdown(mmss: string, { whole = true } = {}): RegExp {
  const [minutes, seconds] = mmss.split(":").map(Number);
  const total = minutes * 60 + seconds;
  const shown = [0, 1, 2]
    .map((late) => Math.max(0, total - late))
    .map(
      (left) =>
        `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`,
    );
  return new RegExp(`${whole ? "^" : ""}(${shown.join("|")})$`);
}

async function openCookView(page: Page) {
  const button = page.getByRole("button", { name: "Cook view" });
  await expectHydrated(button);
  await button.click();
  const view = page.getByRole("dialog", { name: `Cook view: ${NAME}` });
  await expect(view).toBeVisible();
  return view;
}

test.describe("Cook view, one step at a time (42c2)", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("two-pages");
    await writePie(request, await createApiToken());
  });

  test("Back and Done walk the steps, each with the lines it uses", async ({
    page,
  }) => {
    await page.goto(`/recipe/${SLUG}`);
    const view = await openCookView(page);
    const progress = view.getByTestId("cook-progress");
    const layout = view.getByRole("group", { name: "Layout" });

    await expect(
      layout.getByRole("button", { name: "One step" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(progress).toHaveText("Step 1 of 4");
    const step = view.getByTestId("cook-step");
    await expect(step).toContainText("Whisk the flour and salt.");
    await expect(step).toContainText("Crust");
    /* 42c1's matches for this step, as checkboxes. */
    await expect(
      view.getByRole("region", { name: "For this step" }).getByRole("checkbox"),
    ).toHaveCount(3);
    await expect(view.getByRole("button", { name: "Back" })).toBeDisabled();

    /* Done ticks the step and moves on, naming the next one. */
    const done = view.getByTestId("cook-done");
    await expect(done).toContainText("Done · step 2");
    await expect(done).toContainText("Roll it out on a floured counter.");
    await done.click();
    await expect(progress).toHaveText("Step 2 of 4");
    /* Focus follows to the new step, so it is read out. */
    await expect(step).toBeFocused();
    /* "floured" is not flour: a step that names nothing lists nothing. */
    await expect(
      view.getByRole("region", { name: "For this step" }),
    ).toHaveCount(0);

    await view.getByRole("button", { name: "Back" }).click();
    await expect(progress).toHaveText("Step 1 of 4");
    /* Back is now aria-disabled, and keeps focus rather than dropping it. */
    await expect(view.getByRole("button", { name: "Back" })).toBeFocused();
    await expect(step.getByRole("checkbox").first()).toBeChecked();

    await done.click();
    await done.click();
    await expect(progress).toHaveText("Step 3 of 4");
    const eggs = view
      .getByRole("region", { name: "For this step" })
      .getByRole("checkbox", { name: "3 large eggs" });
    await eggs.click();
    await expect(eggs).toBeChecked();

    /* The last step: Done ticks it and then has nowhere to go. */
    await done.click();
    await expect(progress).toHaveText("Step 4 of 4");
    await expect(done).toContainText("Done · last step");
    await done.click();
    await expect(done).toContainText("Last step done");
    await expect(done).toBeDisabled();
    await expect(done).toBeFocused();

    /* "All steps" is the whole checklist, with the same ticks. */
    await layout.getByRole("button", { name: "All steps" }).click();
    await expect(progress).toHaveText("4 of 4 steps done");
    const steps = view.getByRole("region", { name: "Steps" });
    await expect(steps.getByRole("checkbox")).toHaveCount(4);
    for (const box of await steps.getByRole("checkbox").all()) {
      await expect(box).toBeChecked();
    }
    await expect(
      view
        .getByRole("region", { name: "Ingredients" })
        .getByRole("checkbox", { name: "3 large eggs" }),
    ).toBeChecked();
  });

  test("ticks, the step and the layout survive a reload in the same tab", async ({
    page,
  }) => {
    await page.goto(`/recipe/${SLUG}`);
    let view = await openCookView(page);
    await view.getByTestId("cook-done").click();
    await view.getByTestId("cook-done").click();
    await expect(view.getByTestId("cook-progress")).toHaveText("Step 3 of 4");
    await view
      .getByRole("checkbox", { name: "1 cup packed brown sugar" })
      .click();
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);

    await page.reload();
    view = await openCookView(page);
    await expect(view.getByTestId("cook-progress")).toHaveText("Step 3 of 4");
    await expect(
      view.getByRole("checkbox", { name: "1 cup packed brown sugar" }),
    ).toBeChecked();
    await view
      .getByRole("group", { name: "Layout" })
      .getByRole("button", { name: "All steps" })
      .click();
    await expect(view.getByTestId("cook-progress")).toHaveText(
      "2 of 4 steps done",
    );

    /* The app's stored state, about the recipe: ticks by their words. */
    const saved = await page.evaluate(
      (slug) => localStorage.getItem(`app-state:v1:cook-progress:${slug}`),
      SLUG,
    );
    expect(JSON.parse(saved!).value).toMatchObject({
      done: [
        "Whisk the flour and salt. Cut in the butter. Chill for 30 minutes.",
        "Roll it out on a floured counter.",
      ],
      /* As stored: its amount is a scaling tag. */
      gathered: [expect.stringMatching(/cup packed brown sugar$/)],
      step: 2,
      layout: "list",
    });
  });

  test("ticks on the page are still there later, and are the cook view's", async ({
    page,
    context,
  }) => {
    await page.goto(`/recipe/${SLUG}`);
    const flour = page.getByRole("checkbox", {
      name: "1 1/4 cups all-purpose flour",
    });
    const whisk = page.getByRole("checkbox", { name: /^Whisk the flour/ });
    await expectHydrated(flour);
    await flour.click();
    await whisk.click();
    await expect(whisk).toBeChecked();

    /* Another page, and back; and another browser tab. */
    await page.goto("/recipes");
    await page.goto(`/recipe/${SLUG}`);
    await expect(flour).toBeChecked();
    await expect(whisk).toBeChecked();
    const other = await context.newPage();
    await other.goto(`/recipe/${SLUG}`);
    await expect(
      other.getByRole("checkbox", { name: "1 1/4 cups all-purpose flour" }),
    ).toBeChecked();
    await other.close();

    /* The cook view opens on the first step not done, with the same ticks. */
    const view = await openCookView(page);
    await expect(view.getByTestId("cook-progress")).toHaveText("Step 2 of 4");
    await view.getByText("All ingredients").click();
    await expect(
      view.getByRole("checkbox", { name: "1 1/4 cups all-purpose flour" }),
    ).toBeChecked();
    await view.getByTestId("cook-done").click();
    await view.getByRole("button", { name: "Close cook view" }).click();
    await expect(
      page.getByRole("checkbox", { name: /^Roll it out/ }),
    ).toBeChecked();

    /* Clear ticks takes each list's, and Undo brings them back. */
    await page
      .getByRole("button", { name: "Clear ticks, ingredients" })
      .click();
    await expect(flour).not.toBeChecked();
    await page.getByRole("button", { name: "Undo, ingredients" }).click();
    await expect(flour).toBeChecked();
    await page
      .getByRole("button", { name: "Clear ticks, ingredients" })
      .click();
    await page.getByRole("button", { name: "Clear ticks, steps" }).click();
    await expect(flour).not.toBeChecked();
    await page.reload();
    await expectHydrated(flour);
    await expect(flour).not.toBeChecked();
    await expect(whisk).not.toBeChecked();
  });

  test("a phone's Back closes what is open and stays on the recipe", async ({
    page,
  }) => {
    await page.goto("/recipes");
    await page.goto(`/recipe/${SLUG}`);
    const view = await openCookView(page);

    /* A dialog over the cook view goes first. */
    await page.keyboard.press("ControlOrMeta+k");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await expect(palette).toBeVisible();
    await pressPhoneBack(page);
    await expect(palette).toHaveCount(0);
    await expect(view).toBeVisible();

    await pressPhoneBack(page);
    await expect(view).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
    await expect(page.getByRole("button", { name: "Cook view" })).toBeFocused();

    /* It opens and closes again, and Escape does the same. */
    await openCookView(page);
    await pressPhoneBack(page);
    await expect(view).toHaveCount(0);
    await openCookView(page);
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
  });

  test("a plan's link into the cook view closes the same way", async ({
    page,
  }) => {
    await page.goto(`/recipe/${SLUG}?cook=1`);
    const view = page.getByRole("dialog", { name: `Cook view: ${NAME}` });
    await expect(view).toBeVisible();
    await expect(
      view.getByRole("button", { name: "Close cook view" }),
    ).toBeFocused();
    await pressPhoneBack(page);
    await expect(view).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/recipe/${SLUG}$`));
  });
});

test.describe("Timer buttons in step text (42c2)", () => {
  test.beforeEach(async ({ resetData, request, createApiToken, page }) => {
    await resetData("two-pages");
    await writePie(request, await createApiToken());
    await page.clock.install({ time: new Date("2026-10-19T17:00:00Z") });
  });

  test("a timer counts down, several run at once, and they outlive the cook view", async ({
    page,
  }) => {
    await page.goto(`/recipe/${SLUG}`);
    const bake = page.getByRole("button", { name: "Start timer: 50 minutes" });
    await expectHydrated(bake);
    await expect(
      page.getByRole("button", { name: "Start timer: 30 minutes" }),
    ).toBeVisible();

    await bake.click();
    const tray = page.getByRole("region", { name: "Timers" });
    const timer = (label: string) =>
      tray.getByRole("timer", { name: new RegExp(`^${label}:`) });
    await expect(timer("Step 4 · 50 minutes")).toHaveText(countdown("50:00"));
    await expect(page.getByTestId("timer-announcer")).toHaveText(
      "Timer started: Step 4 · 50 minutes",
    );

    await page.clock.fastForward("10:00");
    await expect(timer("Step 4 · 50 minutes")).toHaveText(countdown("40:00"));
    /* The running button shows its countdown too, and now pauses. */
    await expect(
      page.getByRole("button", { name: /^Pause timer: 50 minutes/ }),
    ).toContainText(countdown("40:00", { whole: false }));

    await page.getByRole("button", { name: "Start timer: 25 minutes" }).click();
    await expect(tray.getByTestId("timer-row")).toHaveCount(2);

    /* The cook view shares the timers: the same two, at step 4 the same buttons. */
    const view = await openCookView(page);
    const viewTray = view.getByRole("region", { name: "Timers" });
    await expect(viewTray.getByTestId("timer-row")).toHaveCount(2);
    for (let i = 0; i < 3; i++) await view.getByTestId("cook-done").click();
    await expect(view.getByTestId("cook-progress")).toHaveText("Step 4 of 4");
    const stepButtons = view
      .getByTestId("cook-step")
      .getByTestId("timer-button");
    await expect(stepButtons).toHaveCount(2);
    for (const button of await stepButtons.all()) {
      await expect(button).toHaveAttribute("data-timer-status", "running");
    }

    await page.clock.fastForward("25:00");
    const cover = viewTray.getByRole("timer", {
      name: /^Step 4 · 25 minutes:/,
    });
    await expect(cover).toHaveText(/^Done 0:0\d ago$/);
    /* `has` is relative to the row: a locator from the page, not the tray. */
    await expect(
      viewTray.getByTestId("timer-row").filter({
        has: page.getByRole("timer", { name: /^Step 4 · 25 minutes:/ }),
      }),
    ).toHaveAttribute("data-timer-status", "done");
    /* Said inside the dialog; the page's region stays quiet meanwhile. */
    await expect(view.getByTestId("timer-announcer")).toHaveText(
      "Timer done: Step 4 · 25 minutes",
    );
    await expect(
      viewTray.getByRole("timer", { name: /^Step 4 · 50 minutes:/ }),
    ).toHaveText(countdown("15:00"));

    /* Closed, the page's tray still has both. */
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
    await expect(timer("Step 4 · 25 minutes")).toHaveText(/^Done 0:\d\d ago$/);
    await expect(timer("Step 4 · 50 minutes")).toHaveText(countdown("15:00"));

    /* Paused, the clock moves and the timer does not. */
    await tray
      .getByRole("button", { name: "Pause Step 4 · 50 minutes" })
      .click();
    await expect(
      tray.getByRole("button", { name: "Resume Step 4 · 50 minutes" }),
    ).toBeVisible();
    const pausedAt = await timer("Step 4 · 50 minutes").textContent();
    await page.clock.fastForward("05:00");
    await expect(timer("Step 4 · 50 minutes")).toHaveText(pausedAt!);
    /* Done five minutes ago, and ringing since. */
    await tray
      .getByRole("button", { name: "Stop Step 4 · 25 minutes" })
      .click();
    await expect(tray.getByTestId("timer-row")).toHaveCount(1);
  });

  test("a finished timer rings until Stop, on the page and in the cook view", async ({
    page,
  }) => {
    await page.goto(`/recipe/${SLUG}`);
    const cover = page.getByRole("button", { name: "Start timer: 25 minutes" });
    await expectHydrated(cover);
    await cover.click();
    await page.getByRole("button", { name: "Start timer: 30 minutes" }).click();
    await page.clock.fastForward("25:01");
    const tray = page.getByRole("region", { name: "Timers" });
    const stop = tray.getByRole("button", { name: "Stop Step 4 · 25 minutes" });
    await expect(stop).toBeInViewport();
    /* Over a dialog opened on top, the search palette, which hides what is
       outside it from roles: found by its test id, pressed all the same. */
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.locator("[data-timer-ringing]").getByText("Stop").click();
    await expect(page.getByTestId("timer-row")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    const view = await openCookView(page);
    await page.clock.fastForward("05:00");
    const viewStop = view.getByRole("button", {
      name: "Stop Step 1 · 30 minutes",
    });
    await expect(viewStop).toBeInViewport();
    await view.getByRole("button", { name: "Ring once from now on" }).click();
    await expect(viewStop).toBeHidden();
    await expect(
      view.getByRole("button", { name: "Clear Step 1 · 30 minutes" }),
    ).toBeVisible();
  });
});

/** What a tap at a point reaches, by its test id or its role. */
function reaches(page: Page, x: number, y: number) {
  return page.evaluate(
    ([left, top]) =>
      document
        .elementFromPoint(left, top)
        ?.closest("button, label")
        ?.getAttribute("aria-label") ?? "",
    [x, y],
  );
}

test("a cancelled timer comes back with Undo", async ({
  page,
  resetData,
  request,
  createApiToken,
}) => {
  await resetData("two-pages");
  await writePie(request, await createApiToken());
  await page.clock.install({ time: new Date("2026-10-19T17:00:00Z") });
  await page.goto(`/recipe/${SLUG}`);
  const bake = page.getByRole("button", { name: "Start timer: 50 minutes" });
  await expectHydrated(bake);
  await bake.click();
  await page.clock.fastForward("10:00");
  await page
    .getByRole("button", { name: "Cancel Step 4 · 50 minutes" })
    .click();
  await expect(page.getByTestId("timer-row")).toHaveCount(0);
  await expectNoViolations(page);
  await page.getByRole("button", { name: "Undo, Step 4 · 50 minutes" }).click();
  await expect(
    page.getByRole("timer", { name: /^Step 4 · 50 minutes:/ }),
  ).toHaveText(countdown("40:00"));

  /* Left alone, it is gone. */
  await page
    .getByRole("button", { name: "Cancel Step 4 · 50 minutes" })
    .click();
  await page.mouse.move(0, 0);
  await page.clock.fastForward("00:11");
  await expect(page.getByTestId("timer-cancelled")).toHaveCount(0);
});

test.describe("The small window on top", () => {
  /*
   * A plain pop-up stands in for the browser's own (Document
   * Picture-in-Picture), which the test browser can't be asked for: what is
   * drawn in it, and that its buttons are the page's, is the same.
   */
  test.beforeEach(async ({ page, resetData, request, createApiToken }) => {
    await resetData("two-pages");
    await writePie(request, await createApiToken());
    await page.addInitScript(() => {
      Object.defineProperty(window, "documentPictureInPicture", {
        configurable: true,
        value: {
          requestWindow: async (size: { width: number; height: number }) =>
            window.open(
              "",
              "",
              `popup,width=${size.width},height=${size.height}`,
            ),
        },
      });
    });
  });

  for (const mode of ["light", "dark"] as const) {
    test(`has the step and the timers, in ${mode} mode`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto(`/recipe/${SLUG}`);
      await expectMode(page, mode);
      const view = await openCookView(page);
      const toggle = view.getByRole("button", { name: "Small window on top" });
      const opening = page.waitForEvent("popup");
      await toggle.click();
      const small = await opening;
      await expect(toggle).toHaveAttribute("aria-pressed", "true");

      const step = small.getByTestId("small-step");
      await expect(step).toContainText("Step 1 of 4");
      await expect(step).toContainText("1/2 teaspoon salt");
      await small
        .getByRole("button", { name: "Start timer: 30 minutes" })
        .click();
      await expect(small.getByRole("timer")).toHaveText(/^(30:00|29:\d\d)$/);
      await expect(view.getByRole("timer")).toBeVisible();
      await small.getByRole("button", { name: "Done", exact: true }).click();
      await expect(view.getByTestId("cook-progress")).toHaveText("Step 2 of 4");
      await expect(step).toContainText("Step 2 of 4");

      /* The page's own styles and colours. */
      const paint = (of: Page) =>
        of.evaluate(() => {
          const { backgroundColor, color, fontFamily } = getComputedStyle(
            document.body,
          );
          return { backgroundColor, color, fontFamily };
        });
      expect(await paint(small)).toEqual(await paint(page));
      await expectNoViolations(small);
      await testInfo.attach(`small-window-${mode}`, {
        body: await small.screenshot(),
        contentType: "image/png",
      });

      /* The timer stays in it when the cook view closes. */
      await view.getByRole("button", { name: "Close cook view" }).click();
      await expect(step).toHaveCount(0);
      await expect(small.getByRole("timer")).toBeVisible();
      const closed = small.waitForEvent("close");
      await openCookView(page);
      await toggle.click();
      await closed;
    });
  }
});

test.describe("Cook view accessibility (42c2)", () => {
  test.beforeEach(async ({ resetData, request, createApiToken }) => {
    await resetData("two-pages");
    await writePie(request, await createApiToken());
  });

  for (const mode of ["light", "dark"] as const) {
    test(`the cook view with a running timer stays WCAG 2.2 AA in ${mode} mode`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.goto(`/recipe/${SLUG}`);
      await expectMode(page, mode);
      const bake = page.getByRole("button", {
        name: "Start timer: 50 minutes",
      });
      await expectHydrated(bake);
      await bake.click();
      /* The page with its tray first, then the view in both layouts. */
      await expectNoViolations(page);
      const view = await openCookView(page);
      await expect(view.getByTestId("timer-row")).toHaveCount(1);
      await expectNoViolations(page);
      await view
        .getByRole("group", { name: "Layout" })
        .getByRole("button", { name: "All steps" })
        .click();
      await expectNoViolations(page);
    });

    test(`a ringing timer stays WCAG 2.2 AA in ${mode} mode`, async ({
      page,
    }, testInfo) => {
      await page.clock.install({ time: new Date("2026-10-19T17:00:00Z") });
      await page.emulateMedia({ colorScheme: mode, reducedMotion: "reduce" });
      await page.goto(`/recipe/${SLUG}`);
      await expectMode(page, mode);
      const cover = page.getByRole("button", {
        name: "Start timer: 25 minutes",
      });
      await expectHydrated(cover);
      await cover.click();
      await page.clock.fastForward("27:00");
      await expect(
        page.getByRole("button", { name: "Stop Step 4 · 25 minutes" }),
      ).toBeVisible();
      await expectNoViolations(page);
      await testInfo.attach(`ringing-${mode}`, {
        body: await page.screenshot(),
        contentType: "image/png",
      });
      const view = await openCookView(page);
      await expect(view.locator("[data-timer-ringing]")).toHaveCount(1);
      await expectNoViolations(page);
    });
  }
});

test.describe("Cook view on a phone @mobile", () => {
  test("one step fits the phone, with no sideways scroll @mobile", async ({
    page,
    resetData,
    request,
    createApiToken,
  }) => {
    await resetData("two-pages");
    await writePie(request, await createApiToken());
    await page.clock.install({ time: new Date("2026-10-19T17:00:00Z") });
    await page.goto(`/recipe/${SLUG}`);
    const view = await openCookView(page);
    for (let i = 0; i < 3; i++) await view.getByTestId("cook-done").click();
    /* Paused from here, so the countdown in the screenshot holds still. */
    await page.clock.pauseAt(new Date("2026-10-19T18:00:00Z"));
    await view.getByRole("button", { name: "Start timer: 50 minutes" }).click();
    await page.clock.fastForward("12:00");
    await expect(
      view.getByRole("timer", { name: /^Step 4 · 50 minutes:/ }),
    ).toHaveText("38:00");

    const overflow = await view.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    /* 44px for a thumb, and a tap just off a timer's words is the timer's. */
    for (const name of [/^1× /, "One step", "New timer", "Close cook view"]) {
      const box = await view.getByRole("button", { name }).boundingBox();
      expect(box!.height, String(name)).toBeGreaterThanOrEqual(40);
    }
    const cover = await view
      .getByRole("button", { name: "Start timer: 25 minutes" })
      .boundingBox();
    expect(
      await reaches(
        page,
        cover!.x + cover!.width / 2,
        cover!.y + cover!.height + 4,
      ),
    ).toBe("Start timer: 25 minutes");
    /* No computer to keep a window on top of. */
    await expect(
      view.getByRole("button", { name: "Small window on top" }),
    ).toBeHidden();
    /* The Back/Done bar is on screen at the bottom. */
    await expect(
      view.getByRole("navigation", { name: "Steps" }),
    ).toBeInViewport();
    await snapshotPage(page, "cook-view-mobile.png", { fullPage: false });
  });
});
