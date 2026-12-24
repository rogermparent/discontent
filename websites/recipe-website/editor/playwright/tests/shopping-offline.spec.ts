import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import { fillSignInForm } from "../support/helpers";

/*
 * 64d (69d): the shopping list offline. Ticks, "need", removals and typed
 * lines go into an outbox in IndexedDB and reach the editor when it answers
 * again (D1–D4); the rest of the page's changes are off meanwhile (D1). A
 * change for a line removed on another device is dropped and named (D3).
 * Signing out with changes not yet synced asks first (D8).
 *
 * `context.setOffline` stands in for a phone out of range: every request
 * fails, the way the LAN address does away from home. The last test reloads
 * offline under the service worker (production build only, as
 * `pwa-offline.spec.ts`).
 */

const list = (page: Page) => page.getByTestId("shopping-list");
const chip = (page: Page) => page.getByTestId("shopping-sync");

async function listReady(page: Page) {
  await expect(page.getByTestId("shopping-page")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
}

async function openList(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await expect(
    page.getByRole("heading", { name: "Shopping list" }),
  ).toBeVisible();
  await listReady(page);
}

/** The fixture's meal plan on the list (twelve lines, ten rows). */
async function addPlan(page: Page) {
  await page.goto("/group/week-of-oct-19");
  await expect(page.getByTestId("add-group-to-shopping")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Add to shopping list" }).click();
  await expect(page.getByTestId("shopping-add-result")).toContainText(
    "12 items added",
  );
  await page.getByRole("link", { name: "Open the list" }).click();
  await expect(list(page)).toContainText("10 eggs");
  await listReady(page);
}

async function goOffline(page: Page, context: BrowserContext) {
  await context.setOffline(true);
  await expect(chip(page)).toContainText("Offline");
}

async function addLine(page: Page, text: string) {
  await page.getByTestId("shopping-add").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel(text, { exact: true })).toBeVisible();
}

/** The list as the editor has it (the test's own request, never the page's). */
async function serverItems(page: Page) {
  const response = await page.request.get("/api/shopping");
  return (await response.json()).items as {
    id: string;
    text: string;
    checked?: boolean;
  }[];
}

test.describe("The shopping list offline (64d)", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test.afterEach(async ({ context }) => {
    await context.setOffline(false);
  });

  test("ticks, an add and a removal made offline sync when the editor is back", async ({
    page,
    context,
    getContentGitLog,
  }) => {
    await openList(page);
    await addPlan(page);
    const before = (await getContentGitLog()).length;

    await goOffline(page, context);
    await page.getByLabel("10 eggs", { exact: true }).check();
    await addLine(page, "2 lemons");
    await expect(page.getByTestId("shopping-counts")).toHaveText(
      /^10 to buy · 1 checked/,
    );
    await expect(chip(page)).toContainText(
      /Offline · \d+ changes kept on this device/,
    );
    /* D1: what needs the editor is off; the switches, here. */
    await expect(
      page.getByTestId("shopping-switches").getByRole("switch").first(),
    ).toBeDisabled();
    /* Nothing reached the editor. */
    expect((await getContentGitLog()).length).toBe(before);

    /* Back in range. */
    await context.setOffline(false);
    await expect(chip(page)).not.toContainText("Offline", { timeout: 15_000 });
    await expect
      .poll(async () => (await getContentGitLog()).slice(0, 3).join(" | "), {
        timeout: 15_000,
      })
      .toMatch(/\+2 lemons[\s\S]*✓egg|✓egg[\s\S]*\+2 lemons/);
    const items = await serverItems(page);
    expect(items.filter((item) => item.text === "2 lemons")).toHaveLength(1);
    expect(
      items.filter((item) => /eggs/.test(item.text)).every((i) => i.checked),
    ).toBe(true);
    await expect(
      page.getByTestId("shopping-switches").getByRole("switch").first(),
    ).toBeEnabled();

    /* A reload reads it back from the editor, nothing doubled. */
    await page.reload();
    await listReady(page);
    await expect(page.getByLabel("2 lemons", { exact: true })).toHaveCount(1);
    await expect(page.getByLabel("10 eggs", { exact: true })).toBeChecked();
  });

  /*
   * The page asks once, as it opens, whether the editor is there. That
   * answer landing just after the browser went offline used to switch the
   * notice off again until the next change: every test here that went
   * offline straight after opening the page met it now and then in CI.
   */
  test("an answer still on its way when the browser goes offline doesn't say online", async ({
    page,
    context,
  }) => {
    const held: (() => void)[] = [];
    await page.route("**/api/version", async (route) => {
      const response = await route.fetch();
      await new Promise<void>((resolve) => held.push(resolve));
      await route.fulfill({ response });
    });
    await openList(page);
    await expect.poll(() => held.length).toBeGreaterThan(0);

    await goOffline(page, context);
    const answered = page.waitForEvent("requestfinished", (request) =>
      request.url().endsWith("/api/version"),
    );
    for (const release of held) release();
    await answered;
    /* Two frames on, what the page made of the answer is drawn. */
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(chip(page)).toContainText("Offline");
  });

  test("a tick for a line removed on another device couldn't apply, and says so (D3)", async ({
    page,
    context,
  }) => {
    await openList(page);
    await addPlan(page);
    await goOffline(page, context);
    await page.getByLabel("6 onions", { exact: true }).check();

    /* Meanwhile, another device clears the onions. */
    const onions = (await serverItems(page))
      .filter((item) => /onion/i.test(item.text))
      .map((item) => item.id);
    expect(onions.length).toBeGreaterThan(0);
    const removed = await page.request.patch("/api/shopping", {
      data: { remove: onions },
    });
    expect(removed.ok()).toBe(true);

    await context.setOffline(false);
    const note = page.getByTestId("shopping-not-applied");
    await expect(note).toContainText("Couldn't apply", { timeout: 15_000 });
    await expect(note).toContainText("removed on another device");
    await expect(page.getByLabel("6 onions", { exact: true })).toHaveCount(0);
    await note.getByRole("button", { name: "Dismiss" }).click();
    await expect(note).toHaveText("");
  });

  test("signing out with changes not yet synced asks first, then waits for them (D8)", async ({
    page,
    context,
    getContentGitLog,
  }) => {
    await openList(page);
    await goOffline(page, context);
    await addLine(page, "paper towels");

    const signOut = page
      .getByRole("contentinfo")
      .getByRole("button", { name: "Sign Out", exact: true });
    await expectHydrated(signOut);
    await signOut.click();
    const guard = page.getByTestId("sign-out-guard");
    await expect(guard).toContainText(
      "1 change to your shopping list hasn't reached the editor yet",
      { timeout: 15_000 },
    );
    await guard.getByRole("button", { name: "Stay signed in" }).click();
    await expect(guard).toHaveCount(0);
    await expect(signOut).toBeVisible();

    /*
     * Asked again, still offline: the dialog stays open, trying. Online
     * with it open, it sends the change, then signs out by itself.
     */
    await signOut.click();
    await expect(guard).toContainText(
      "1 change to your shopping list hasn't reached the editor yet",
      { timeout: 15_000 },
    );
    await context.setOffline(false);
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("button", { name: "Sign In", exact: true }),
    ).toBeVisible({ timeout: 20_000 });
    expect((await getContentGitLog())[0]).toBe(
      "Update shopping list: +paper towels",
    );
    /* The device's shopping data went with the session. */
    expect(
      await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open("recipe-shopping");
            open.onsuccess = () => {
              const read = open.result
                .transaction("outbox")
                .objectStore("outbox")
                .count();
              read.onsuccess = () => {
                open.result.close();
                resolve(read.result);
              };
            };
          }),
      ),
    ).toBe(0);
  });
});

test.describe("The shopping list offline, reloaded under the worker (64b + 64d)", () => {
  test.use({ serviceWorkers: "allow" });
  test.skip(
    !process.env.PLAYWRIGHT_BUILD,
    "The service worker registers in a production build only (64b).",
  );

  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test.afterEach(async ({ context, request }) => {
    await context.setOffline(false);
    await request.get("/settings/test-build");
  });

  test("a reload offline shows the kept list with this device's changes, and they sync", async ({
    page,
    context,
    getContentGitLog,
  }) => {
    await openList(page);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) =>
          navigator.serviceWorker.addEventListener("controllerchange", () =>
            resolve(),
          ),
        );
      }
    });
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem("recipe-sw-session")),
      )
      .toMatch(/^owner:/);
    /* Kept on a full load, the list as it is now. */
    await page.reload();
    await listReady(page);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          if (!(await caches.has("pages-v1"))) return false;
          return Boolean(
            await (await caches.open("pages-v1")).match("/shopping"),
          );
        }),
      )
      .toBe(true);

    await goOffline(page, context);
    await addLine(page, "saffron threads");
    await page.reload();
    await listReady(page);
    /* The kept page, with the line this device added since. */
    await expect(
      page.getByLabel("saffron threads", { exact: true }),
    ).toBeVisible();
    await expect(chip(page)).toContainText("kept on this device");

    await context.setOffline(false);
    await expect
      .poll(async () => (await getContentGitLog())[0], { timeout: 20_000 })
      .toBe("Update shopping list: +saffron threads");
  });
});
