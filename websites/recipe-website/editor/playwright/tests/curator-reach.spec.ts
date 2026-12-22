import { test, expect, type Page } from "../support/test";
import { fillSignInForm, signIn } from "../support/helpers";
import { expectHydrated } from "../support/hydration";
import { expectMode, expectNoViolations } from "../support/a11y";

/*
 * 65f (Roger: "make curator easier to get to since I use it a lot as an
 * entry point", on the editor, mostly from the installed app on a phone):
 * a "Curator" link in the masthead at every width, the phone's included;
 * and the manifest's shortcuts (`pwa-manifest.spec`). 65f's "Ask the
 * curator" field at the top of the homepage went in 66a (Roger: "The search
 * ask toggle is enough ui for search bar, making the second curator bar up
 * top redundant"): the search bar's Ask hands a curation ask to `/curator`
 * with it filled in (⌘K's hand-off, `curatorOffers`, `?prompt=`), and
 * "Waiting on you" stays as a link at the date line's end.
 *
 * The curator's rule stands: signed in, with a model set up (without one
 * nothing links it; since 68s its page is the no-AI picker). A test model
 * is on only so it is offered — no model is asked anything: an ask is
 * filled in, never started.
 */

const FIRST_VISIT = 30_000;

async function useModel(page: Page, on: boolean) {
  const response = await page.request.get(
    on
      ? `/settings/test-llm?url=${encodeURIComponent("http://127.0.0.1:9")}`
      : "/settings/test-llm",
  );
  expect(response.ok()).toBe(true);
}

async function signedIn(page: Page) {
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeAttached();
}

const mastheadCurator = (page: Page) =>
  page
    .getByRole("banner")
    .getByRole("link", { name: "Curator", exact: true })
    .filter({ visible: true });

test.describe("The curator within reach (65f)", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("one-recipe");
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("the masthead links it for the owner, marked on its page", async ({
    page,
  }) => {
    /* A guest: no link, as in the footer. */
    await page.goto("/");
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Curator" }),
    ).toHaveCount(0);

    await signedIn(page);
    const link = mastheadCurator(page);
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", "/curator");
    await expect(link).not.toHaveAttribute("aria-current", "page");
    /* On the desktop row it is the row's control height (36 px, as the
     * search field and Appearance), not the phone's 44 px — taller, its
     * edge crowded what scrolls under the sticky masthead (fill-uses'
     * axe target spacing, 65f review). */
    const appearance = page
      .getByRole("banner")
      .getByRole("button", { name: "Appearance" })
      .filter({ visible: true });
    const [mine, theirs, banner] = await Promise.all([
      link.boundingBox(),
      appearance.boundingBox(),
      page.getByRole("banner").boundingBox(),
    ]);
    expect(mine!.height).toBe(theirs!.height);
    expect(mine!.y).toBe(theirs!.y);
    expect(
      banner!.y + banner!.height - (mine!.y + mine!.height),
    ).toBeGreaterThanOrEqual(10);

    await link.click();
    await expect(page).toHaveURL(/\/curator$/, { timeout: FIRST_VISIT });
    await expect(mastheadCurator(page)).toHaveAttribute("aria-current", "page");
  });

  test("a guest sent to sign in comes back to the curator", async ({
    page,
  }) => {
    await page.goto("/curator", { timeout: FIRST_VISIT });
    await expect(page).toHaveURL(/\/login\?redirectTo=%2Fcurator$/);
    await fillSignInForm(page);
    await expect(page).toHaveURL(/\/curator$/, { timeout: FIRST_VISIT });
    await expect(mastheadCurator(page)).toHaveAttribute("aria-current", "page");
  });

  test("no model, no link (the page is only the picker)", async ({ page }) => {
    await signedIn(page);
    await useModel(page, false);
    await page.goto("/");
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Curator" }),
    ).toHaveCount(0);
    await expect(page.getByTestId("home-waiting")).toHaveCount(0);
  });

  test("the home Ask hands a curation ask to the curator, filled in", async ({
    page,
  }) => {
    /* A guest's homepage has no Ask and no Waiting on you. */
    await page.goto("/");
    await expect(page.getByTestId("home-waiting")).toHaveCount(0);
    await expect(page.getByTestId("home-ask-switch")).toHaveCount(0);
    await expect(page.getByTestId("home-curator")).toHaveCount(0);

    await signedIn(page);
    /* 65f's field is gone; Waiting on you stays, a link to that view
     * (66c: `/curator` itself opens on the ask). */
    await expect(page.getByTestId("home-curator")).toHaveCount(0);
    await expect(page.getByTestId("home-waiting")).toHaveAttribute(
      "href",
      "/curator?show=waiting",
    );

    const ask = page
      .getByTestId("home-ask-switch")
      .getByRole("button", { name: "Ask" });
    await expectHydrated(ask);
    await ask.click();
    const field = page.getByLabel("Your question");
    await field.fill("find two pork shoulder braises");
    /* ⌘K's rule: a "find …" is the curator's — offered under the box. */
    const offer = page.getByTestId("home-ask-curator");
    await expect(offer).toHaveText(
      "Ask the curator: “find two pork shoulder braises”",
    );
    await expect(offer).toHaveAttribute(
      "href",
      "/curator?prompt=find%20two%20pork%20shoulder%20braises",
    );
    /* Enter opens it: filled in, not started (the person starts it there). */
    await field.press("Enter");
    await expect(page).toHaveURL(
      /\/curator\?prompt=find%20two%20pork%20shoulder%20braises$/,
      { timeout: FIRST_VISIT },
    );
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("find two pork shoulder braises", { timeout: FIRST_VISIT });

    /* The curator's own guess (66a): a plan reaches it too, its intent
     * named in the link. */
    await page.goto("/");
    const again = page
      .getByTestId("home-ask-switch")
      .getByRole("button", { name: "Ask" });
    await expectHydrated(again);
    await again.click();
    await page.getByLabel("Your question").fill("plan dinners for the week");
    await expect(page.getByTestId("home-ask-curator")).toHaveAttribute(
      "href",
      "/curator?prompt=plan%20dinners%20for%20the%20week&intent=plan",
    );
    await page.getByLabel("Your question").press("Enter");
    await expect(page).toHaveURL(/&intent=plan$/, { timeout: FIRST_VISIT });
    const prompt = page.getByLabel("What should the curator do?", {
      exact: true,
    });
    await expect(prompt).toHaveValue("plan dinners for the week", {
      timeout: FIRST_VISIT,
    });
    /* It opens on the hand-off's intent, pressed, and nothing runs. */
    const plan = page
      .getByTestId("curator-intents")
      .locator('[data-intent="plan"]');
    await expect(plan).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("curator-run")).toHaveCount(0);
    /* Edited, the ask is guessed afresh: the hand-off's pick lets go. */
    await expectHydrated(prompt);
    await prompt.fill("tag my soups as winter");
    await expect(plan).toHaveAttribute("aria-pressed", "false");
  });

  test("a guess that isn't a request is offered, and Enter stays Ask's", async ({
    page,
  }) => {
    const asked: string[] = [];
    await page.route("**/api/ask", async (route) => {
      asked.push(
        (route.request().postDataJSON() as { question: string }).question,
      );
      await route.fulfill({
        json: { url: "/make", label: "What can I make?" },
      });
    });
    await signedIn(page);
    const ask = page
      .getByTestId("home-ask-switch")
      .getByRole("button", { name: "Ask" });
    await expectHydrated(ask);
    await ask.click();
    const field = page.getByLabel("Your question");
    await field.fill("christmas menu");
    /* The guess places it (a plan): the link is there, said politely. */
    await expect(page.getByTestId("home-ask-curator")).toHaveAttribute(
      "href",
      "/curator?prompt=christmas%20menu&intent=plan",
    );
    await expect(page.getByTestId("home-ask-offer-status")).toHaveText(
      /The curator can take this ask/,
    );
    await field.press("Enter");
    await expect(page).toHaveURL(/\/make$/, { timeout: FIRST_VISIT });
    expect(asked).toEqual(["christmas menu"]);
  });

  test("a plain question in the home Ask stays Ask's", async ({ page }) => {
    const asked: string[] = [];
    await page.route("**/api/ask", async (route) => {
      asked.push(
        (route.request().postDataJSON() as { question: string }).question,
      );
      await route.fulfill({
        json: { url: "/make", label: "What can I make?" },
      });
    });
    await signedIn(page);
    const ask = page
      .getByTestId("home-ask-switch")
      .getByRole("button", { name: "Ask" });
    await expectHydrated(ask);
    await ask.click();
    const field = page.getByLabel("Your question");
    await field.fill("what's a substitute for buttermilk");
    await expect(page.getByTestId("home-ask-curator")).toHaveCount(0);
    await field.press("Enter");
    await expect(page).toHaveURL(/\/make$/, { timeout: FIRST_VISIT });
    expect(asked).toEqual(["what's a substitute for buttermilk"]);
  });

  /* Waiting on you and the masthead link in both modes (the owner's theme). */
  for (const mode of ["light", "dark"] as const) {
    test(`the homepage with them has no WCAG2AA violations in ${mode} mode`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: mode });
      await signedIn(page);
      await expectMode(page, mode);
      await expect(page.getByTestId("home-waiting")).toBeVisible();
      await expect(mastheadCurator(page)).toBeVisible();
      await expectNoViolations(page);
    });
  }
});

test.describe("The curator within reach @mobile", () => {
  test.beforeEach(async ({ page, resetData }) => {
    await resetData("one-recipe");
    await useModel(page, true);
  });

  test.afterEach(async ({ page }) => {
    await useModel(page, false);
  });

  test("one tap from the top bar, no menu opened, thumb-sized", async ({
    page,
  }) => {
    await signedIn(page);
    /* The desktop row is hidden; the link is the phone's own. */
    await expect(
      page.getByRole("banner").getByRole("navigation", { name: "Site" }),
    ).toBeHidden();
    const link = mastheadCurator(page);
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
    /* The row still fits the phone. */
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await link.click();
    await expect(page).toHaveURL(/\/curator$/, { timeout: FIRST_VISIT });
  });

  /* 65f review: the narrowest phone with a job running and a link waiting
   * — both live chips beside the three icons — still fits: the wordmark
   * gives way, not the row. */
  test("fits 360 px with the live chips showing", async ({ page }) => {
    await page.route("**/api/jobs/live", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ running: 2, queued: 1, needsYou: 1 }),
      }),
    );
    await page.setViewportSize({ width: 360, height: 780 });
    await signedIn(page);
    await expect(
      page.getByTestId("jobs-live-chip").filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByTestId("links-need-you-chip").filter({ visible: true }),
    ).toBeVisible();
    const link = mastheadCurator(page);
    await expect(link).toBeVisible();
    const fit = await page.evaluate(() => {
      const row = document.querySelector("header")!.firstElementChild!;
      return {
        page:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
        row: row.scrollWidth - row.clientWidth,
      };
    });
    expect(fit.page).toBeLessThanOrEqual(0);
    expect(fit.row).toBeLessThanOrEqual(0);
    const box = await link.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  });

  test("the home Ask fits the phone and hands off; Waiting on you is thumb-sized", async ({
    page,
  }) => {
    await signedIn(page);
    const waiting = page.getByTestId("home-waiting");
    await expect(waiting).toBeVisible();
    expect((await waiting.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );
    const ask = page
      .getByTestId("home-ask-switch")
      .getByRole("button", { name: "Ask" });
    await expectHydrated(ask);
    await ask.click();
    const field = page.getByLabel("Your question");
    await field.fill("import https://example.com/stew");
    const offer = page.getByTestId("home-ask-curator");
    await expect(offer).toBeVisible();
    expect((await offer.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    /* What sticks out past the viewport's right edge, named, so a miss
     * says where. */
    const overflow = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const past = [...document.querySelectorAll("body *")]
        .filter((element) => element.getBoundingClientRect().right > width)
        .slice(0, 5)
        .map(
          (element) =>
            `${element.tagName.toLowerCase()}.${String(element.getAttribute("class")).slice(0, 80)} → ${element.getBoundingClientRect().right}`,
        );
      return {
        by: document.documentElement.scrollWidth - width,
        past,
      };
    });
    expect(overflow.by, overflow.past.join("\n")).toBeLessThanOrEqual(0);
    await offer.click();
    await expect(
      page.getByLabel("What should the curator do?", { exact: true }),
    ).toHaveValue("import https://example.com/stew", { timeout: FIRST_VISIT });
  });
});
