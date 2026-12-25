import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectNoViolations } from "../support/a11y";
import { expectHydrated } from "../support/hydration";
import { fillSignInForm } from "../support/helpers";

/*
 * What is added or shared while the editor is out of reach waits on the device
 * and is made once it answers (`docs/away-changes.md`). The editor's address
 * is made to fail as in `pwa-away.spec.ts`: the browser is online, and the
 * worker's own requests fail too. A production build only.
 */
test.use({ serviceWorkers: "allow", viewport: { width: 414, height: 896 } });
test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "The service worker registers in a production build only (64b).",
);

/** Signed in, under the worker, with the library kept. */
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
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("recipe-sw-session")))
    .toMatch(/^owner:[0-9a-f]+$/);
  await page.reload();
  await expect
    .poll(
      () =>
        page.evaluate(async () =>
          Boolean(
            (await caches.has("library-v1")) &&
            (await (await caches.open("library-v1")).match("/__library__")),
          ),
        ),
      { timeout: 25_000, message: "the library kept" },
    )
    .toBe(true);
}

/** Nothing the page or its worker asks of the editor arrives. */
async function leave(context: BrowserContext, baseURL: string) {
  const { origin } = new URL(baseURL);
  const editor = (url: URL) => url.origin === origin;
  await context.route(editor, (route) => route.abort("addressunreachable"));
  return () => context.unroute(editor);
}

const bar = (page: Page) => page.getByTestId("outbox-bar");
const waiting = (page: Page) => page.getByTestId("outbox-waiting");
const sent = (page: Page) => page.getByTestId("outbox-sent");

test.describe("Changes made away from home", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });
  test.afterEach(async ({ context }) => {
    await context.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("a list, a plan, Made it and a share wait, then go once", async ({
    page,
    context,
    baseURL,
    getContentGitLog,
  }) => {
    test.slow();
    await atHome(page);
    const before = (await getContentGitLog()).length;
    const back = await leave(context, baseURL!);

    await page.goto("/recipe/lemonade");
    await expect(page.getByTestId("away-bar")).toContainText(
      "The editor is out of reach",
    );
    await page
      .getByRole("button", { name: "Add to list", exact: true })
      .click();
    await expect(page.getByTestId("shopping-add-result")).toContainText(
      "Kept on this device.",
    );
    await expect(bar(page)).toContainText(
      "1 change waiting. It goes when you’re home.",
    );

    await page.getByTestId("group-picker-trigger").click();
    await page
      .getByTestId("group-picker-row")
      .filter({ hasText: "Weeknight Dinners" })
      .click();
    await expect(page.getByTestId("group-picker-result")).toContainText(
      "Kept on this device.",
    );

    await page.getByTestId("made-it").click();
    await page
      .getByLabel("Note for next time (optional)")
      .fill("Less sugar next time.");
    await page
      .getByTestId("made-it-form")
      .getByRole("button", { name: "Save" })
      .click();
    await expect(page.getByTestId("cooked-log")).toContainText(
      "Kept on this device.",
    );
    await expect(bar(page)).toContainText("3 changes waiting.");

    /* Android opens the app at the share's own address. */
    await page.goto(
      `/share?text=${encodeURIComponent("Look: https://cook.invalid/pie/")}`,
    );
    await expect(page).toHaveURL(/\/outbox$/);
    await expect(waiting(page)).toHaveCount(4);
    await expect(waiting(page).nth(0)).toContainText("Lemonade");
    await expect(waiting(page).nth(2)).toContainText("Less sugar next time.");
    await expect(waiting(page).nth(3)).toContainText("cook.invalid/pie");
    /* Its own part: on so short a page the bottom bar lies over the footer. */
    const own = { include: ['[data-testid="outbox-view"]'] };
    await expectNoViolations(page, own);
    await test.info().attach("away-changes-waiting", {
      body: await page.screenshot(),
      contentType: "image/png",
    });
    expect((await getContentGitLog()).length).toBe(before);

    /* Home: opening the app is enough, as on a phone with no background sync. */
    await back();
    await page.goto("/outbox");
    await expect(sent(page)).toHaveCount(4, { timeout: 30_000 });
    await expect(waiting(page)).toHaveCount(0);
    await expect(page.getByTestId("outbox-view")).toContainText(
      "Lemonade is in Weeknight Dinners.",
    );
    await expectNoViolations(page, own);
    await test.info().attach("away-changes-sent", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    /* Each made once, one commit apiece (a share's import commits nothing
     * until a page is read), and a reload sends nothing again. */
    await page.reload();
    await expect(sent(page)).toHaveCount(4);
    expect((await getContentGitLog()).length).toBe(before + 3);
    const list = await (await page.request.get("/api/shopping")).json();
    const lemons = (list.items as { text: string }[]).map(({ text }) => text);
    expect(lemons.length).toBeGreaterThan(0);
    expect(new Set(lemons).size).toBe(lemons.length);
    await page.goto("/recipe/lemonade");
    await expect(page.getByTestId("next-time")).toHaveText(
      "Next time: Less sugar next time.",
    );
    await expect(bar(page)).toHaveCount(0);
  });

  test("a change to something deleted meanwhile stays, and says why", async ({
    page,
    context,
    baseURL,
    createApiToken,
    request,
  }) => {
    const token = await createApiToken();
    await atHome(page);
    const back = await leave(context, baseURL!);
    await page.goto("/recipe/lemonade");
    await page.getByTestId("made-it").click();
    await page
      .getByLabel("Note for next time (optional)")
      .fill("Worth keeping.");
    await page
      .getByTestId("made-it-form")
      .getByRole("button", { name: "Save" })
      .click();
    await expect(bar(page)).toContainText("1 change waiting.");

    /* At home, on another device. */
    const gone = await request.delete("/api/recipe/lemonade", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(gone.ok()).toBe(true);

    await back();
    await page.goto("/recipes");
    await expect(bar(page)).toContainText("1 change couldn’t be made.", {
      timeout: 30_000,
    });
    const see = bar(page).getByRole("link", { name: "See" });
    await expectHydrated(see);
    await see.click();
    await expect(waiting(page)).toHaveCount(1);
    await expect(waiting(page)).toContainText("The recipe has been deleted.");
    await expect(waiting(page)).toContainText("Worth keeping.");
    await waiting(page)
      .getByRole("button", { name: /^Remove:/ })
      .click();
    await expect(page.getByTestId("outbox-view")).toContainText(
      "Nothing is waiting",
    );
  });
});
