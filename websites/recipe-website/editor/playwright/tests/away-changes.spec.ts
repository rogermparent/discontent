import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import {
  expectNoViolations,
  expectNoViolationsScrolled,
} from "../support/a11y";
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

/** What the device keeps of the owner's own pages, as text; "" for none. */
const mineKept = (page: Page) =>
  page.evaluate(async () => {
    if (!(await caches.has("library-v1"))) return "";
    const hit = await (await caches.open("library-v1")).match("/__mine__");
    return (await hit?.text()) ?? "";
  });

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

  test("the leftovers and the diary open, and what is eaten goes once", async ({
    page,
    context,
    baseURL,
    getContentGitLog,
  }) => {
    test.slow();
    await atHome(page);
    await page.goto("/leftovers");
    const add = page.getByTestId("add-leftovers");
    await expectHydrated(add);
    await add.click();
    await page.getByLabel("What is it?").fill("Takeout rice");
    await page.getByLabel("Portions").fill("3");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const rice = page
      .getByTestId("leftover")
      .filter({ hasText: "Takeout rice" });
    await expect(rice).toBeVisible({ timeout: 20_000 });
    /* As the app asks when it is put away. */
    await page.evaluate(() =>
      navigator.serviceWorker.controller?.postMessage({ type: "keep-mine" }),
    );
    await expect
      .poll(() => mineKept(page), { timeout: 25_000 })
      .toContain("Takeout rice");
    const before = (await getContentGitLog()).length;
    const back = await leave(context, baseURL!);

    await page.goto("/leftovers");
    await expect(page.getByTestId("away-bar")).toBeVisible();
    await expect(rice).toContainText("3 portions");
    await rice.getByRole("button", { name: "Ate one: Takeout rice" }).click();
    await expect(rice).toContainText("2 portions");
    await expect(rice.getByTestId("leftover-waits")).toBeVisible();
    await expect(bar(page)).toContainText("1 change waiting.");
    await expectNoViolationsScrolled(page, { include: ["main"] });

    await page.goto("/recipe/lemonade");
    await page.getByTestId("made-it").click();
    await page
      .getByTestId("made-it-form")
      .getByRole("button", { name: "Save" })
      .click();
    await expect(bar(page)).toContainText("2 changes waiting.");
    await page.goto("/made");
    await expect(page.getByTestId("diary-entry")).toContainText("Lemonade");
    await expectNoViolationsScrolled(page, { include: ["main"] });
    await page.goto("/books");
    await expect(page.getByTestId("away-bar")).toBeVisible();
    await expect(page.getByTestId("mine-not-here")).toHaveCount(0);

    await back();
    await page.goto("/outbox");
    await expect(sent(page)).toHaveCount(2, { timeout: 30_000 });
    await page.reload();
    await expect(sent(page)).toHaveCount(2);
    expect((await getContentGitLog()).length).toBe(before + 2);
    await page.goto("/leftovers");
    await expect(rice).toContainText("2 portions");
    await expect(rice.getByTestId("leftover-waits")).toHaveCount(0);
  });

  test("signing out clears the private pages", async ({
    page,
    context,
    baseURL,
  }) => {
    await atHome(page);
    await expect.poll(() => mineKept(page), { timeout: 25_000 }).toBeTruthy();
    const signOut = page
      .getByRole("contentinfo")
      .getByRole("button", { name: "Sign Out", exact: true });
    await expectHydrated(signOut);
    await signOut.click();
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem("recipe-sw-session")),
      )
      .toBe("guest");
    expect(await mineKept(page)).toBe("");
    /* The shell comes back after the purge, signed out. */
    await expect
      .poll(() =>
        page.evaluate(async () =>
          Boolean(await caches.match("/offline", { ignoreVary: true })),
        ),
      )
      .toBe(true);
    await leave(context, baseURL!);
    await page.goto("/leftovers");
    await expect(page.getByTestId("offline-page")).toBeVisible();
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

  test("an edit saved away is joined with what changed at home, and asks about the same line", async ({
    page,
    context,
    baseURL,
    createApiToken,
    request,
    getContentGitLog,
  }) => {
    test.slow();
    const headers = { authorization: `Bearer ${await createApiToken()}` };
    const stored = async () =>
      (await request.get("/api/recipe/lemonade", { headers })).json();
    await atHome(page);

    const name = page.locator('#recipe-form input[name="name"]');
    const save = page.getByRole("button", { name: "Save", exact: true });
    /** Opened at home, saved away; at home meanwhile, `patch`. */
    const editAway = async (text: string, patch: object) => {
      await page.goto("/recipe/lemonade/edit");
      await expectHydrated(save);
      const back = await leave(context, baseURL!);
      await name.fill(text);
      await save.click();
      await expect(page.getByTestId("recipe-form-kept")).toContainText(
        "Kept on this device.",
      );
      await expect(name).toHaveValue(text);
      await expect(bar(page)).toContainText("1 change waiting.");
      const patched = await request.put("/api/recipe/lemonade", {
        headers,
        data: patch,
      });
      expect(patched.ok()).toBe(true);
      return back;
    };

    const before = (await getContentGitLog()).length;
    let back = await editAway("Pink Lemonade", { recipeYield: "9 glasses" });
    await back();
    await page.goto("/outbox");
    await expect(sent(page)).toContainText(
      "Your edit to Pink Lemonade is saved, with what was changed at home since.",
      { timeout: 30_000 },
    );
    expect(await stored()).toMatchObject({
      name: "Pink Lemonade",
      recipeYield: "9 glasses",
    });
    expect((await getContentGitLog()).length).toBe(before + 2);

    back = await editAway("Rose Lemonade", { name: "Sour Lemonade" });
    await back();
    await page.goto("/outbox");
    await expect(waiting(page)).toContainText(
      "The name changed at home too. Choose which to keep.",
      { timeout: 30_000 },
    );
    expect((await stored()).name).toBe("Sour Lemonade");
    await expectNoViolations(page, {
      include: ['[data-testid="outbox-view"]'],
    });
    await waiting(page).getByRole("link", { name: "Open the edit" }).click();

    const panel = page.getByTestId("changed-since-opened");
    await expect(panel).toBeVisible();
    await expect(name).toHaveValue("Rose Lemonade");
    await panel.getByLabel("Yours").check();
    await panel.getByRole("button", { name: "Keep both changes" }).click();
    await save.click();
    await expect(page).toHaveURL(/\/recipe\/lemonade$/);
    expect((await stored()).name).toBe("Rose Lemonade");
    await expect(bar(page)).toHaveCount(0);
  });
});
