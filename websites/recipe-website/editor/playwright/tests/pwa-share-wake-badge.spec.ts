import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { expectHydrated } from "../support/hydration";
import {
  fillSignInForm,
  markdownEditorReady,
  signIn,
} from "../support/helpers";

/*
 * 65h: the installed app on a phone — a link shared from another app lands
 * on the import, the recipe page keeps the screen on while cooking, and the
 * app's icon shows what waits on you. The Screen Wake Lock and Badging APIs
 * are stand-ins (headless Chromium grants neither), logging what the page
 * asks of them; the waiting count is routed, so no run is planted.
 */

const SHARED_URL = "https://cook.example/katsudon/?utm_source=share";

/**
 * A stand-in Screen Wake Lock that logs requests and releases;
 * `__wakeDrop()` lets every lock go, as the browser does when the page hides.
 */
async function stubWakeLock(page: Page) {
  await page.addInitScript(() => {
    const log: string[] = [];
    const held = new Set<{ release: () => Promise<void> }>();
    const w = window as unknown as {
      __wakeLog: string[];
      __wakeDrop: () => Promise<void>;
    };
    w.__wakeLog = log;
    w.__wakeDrop = async () => {
      for (const sentinel of [...held]) await sentinel.release();
    };
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async (type: string) => {
          log.push(`request:${type}`);
          const listeners: (() => void)[] = [];
          const sentinel = {
            released: false,
            type,
            addEventListener: (_: string, fn: () => void) => listeners.push(fn),
            release: async () => {
              if (sentinel.released) return;
              sentinel.released = true;
              held.delete(sentinel);
              log.push("release");
              listeners.forEach((fn) => fn());
            },
          };
          held.add(sentinel);
          return sentinel;
        },
      },
    });
  });
}

/*
 * Locks held = requests − releases (`next dev` runs effects twice under
 * StrictMode: request, release, request).
 */
const locksHeld = (page: Page) =>
  page.evaluate(() => {
    const log = (window as unknown as { __wakeLog?: string[] }).__wakeLog;
    if (!log) return -1;
    return (
      log.filter((entry) => entry === "request:screen").length -
      log.filter((entry) => entry === "release").length
    );
  });

/** A stand-in Badging API logging each badge: a number, or "clear". */
async function stubBadging(page: Page) {
  await page.addInitScript(() => {
    const log: (number | "clear")[] = [];
    (window as unknown as { __badgeLog: typeof log }).__badgeLog = log;
    Object.defineProperty(navigator, "setAppBadge", {
      configurable: true,
      value: async (n?: number) => {
        log.push(n ?? 0);
      },
    });
    Object.defineProperty(navigator, "clearAppBadge", {
      configurable: true,
      value: async () => {
        log.push("clear");
      },
    });
  });
}

const badgeLog = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __badgeLog: (number | "clear")[] }).__badgeLog,
  );

/*
 * A test model on or off: the curator (and so the badge and the homepage's
 * curator parts) is offered only with one set up. Nothing is asked of it.
 */
const testModel = (page: Page, on: boolean) =>
  page.request.get(
    on
      ? `/settings/test-llm?url=${encodeURIComponent("http://127.0.0.1:9")}`
      : "/settings/test-llm",
  );

test.describe("The installed app on a phone (65h)", () => {
  test.beforeEach(async ({ resetData }) => {
    await resetData("three-recipes");
  });

  test("a shared link lands on the import, through sign-in, with the link filled in", async ({
    page,
  }) => {
    /* Android puts the link inside the text, after the sharing app's words. */
    await page.goto(
      `/share?title=${encodeURIComponent("Katsudon")}&text=${encodeURIComponent(
        `Look at this recipe! ${SHARED_URL}`,
      )}`,
    );
    /* Signed out: sign-in first, then back to the import with the link. */
    await expect(page).toHaveURL(/\/login\?/);
    await fillSignInForm(page);
    await expect(page).toHaveURL(
      `/new-recipe?import=${encodeURIComponent(SHARED_URL)}`,
    );
    await markdownEditorReady(page, "description");
    await expect(
      page.getByLabel("Import from URL", { exact: true }),
    ).toHaveValue(SHARED_URL);
    /* Nothing fetched: Import starts the job, then the review. */
    await expect(page.getByTestId("import-prefilled")).toHaveText(
      "Press Import to fetch this link.",
    );
    await expect(page.getByTestId("import-progress")).toHaveCount(0);
  });

  test("a share with no link opens the import with what was shared, and a note", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.goto(
      `/share?text=${encodeURIComponent("Grandma's soup: 2 cups stock, 1 onion")}`,
    );
    await expect(page).toHaveURL(/\/new-recipe\?shared=/);
    const note = page.getByTestId("shared-note");
    await expect(note).toContainText("Nothing you shared had a link.");
    /* No model in the suite: the words are shown, the link field empty. */
    await expect(page.getByTestId("shared-text")).toHaveText(
      "Grandma's soup: 2 cups stock, 1 onion",
    );
    await expect(
      page.getByLabel("Import from URL", { exact: true }),
    ).toHaveValue("");
  });

  test("Keep screen on: a toggle by Cook view, kept on this device, let go on leaving", async ({
    page,
  }) => {
    await stubWakeLock(page);
    await page.goto("/recipe/first-recipe");
    const toggle = page.getByRole("button", {
      name: "Keep screen on",
      exact: true,
    });
    await expectHydrated(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    const box = await toggle.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(await locksHeld(page)).toBe(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => locksHeld(page)).toBe(1);
    await expect(toggle).toHaveAttribute("data-held", "true");

    /* Kept on this device: the next page load holds the screen again. */
    await page.reload();
    await expectHydrated(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => locksHeld(page)).toBe(1);

    /* The page hid (the lock dropped) and shows again: asked for again. */
    await page.evaluate(() =>
      (window as unknown as { __wakeDrop: () => Promise<void> }).__wakeDrop(),
    );
    await expect.poll(() => locksHeld(page)).toBe(0);
    await page.evaluate(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => locksHeld(page)).toBe(1);

    /* Leaving the page lets it go (a client-side navigation). */
    await page
      .getByRole("banner")
      .getByRole("link", { name: "Saved", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/bookmarks/);
    await expect.poll(() => locksHeld(page)).toBe(0);

    /* Off again: no lock, and it stays off. */
    await page.goto("/recipe/first-recipe");
    await expectHydrated(toggle);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => locksHeld(page)).toBe(0);
    await page.reload();
    await expectHydrated(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
  });

  test("Keep screen on is not drawn where the browser has no wake lock", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete (Navigator.prototype as { wakeLock?: unknown }).wakeLock;
      delete (navigator as { wakeLock?: unknown }).wakeLock;
    });
    await page.goto("/recipe/first-recipe");
    const cook = page.getByRole("button", { name: "Cook view", exact: true });
    await expectHydrated(cook);
    await expect(
      page.getByRole("button", { name: "Keep screen on", exact: true }),
    ).toHaveCount(0);
  });

  test("the app's icon badge shows the waiting count, and clears at 0, signed out and without a curator", async ({
    page,
  }) => {
    await stubBadging(page);
    let pending = 3;
    let reads = 0;
    await page.route("**/api/agent/waiting/count", (route) => {
      reads += 1;
      return route.fulfill({ json: { pending, runs: pending > 0 ? 1 : 0 } });
    });

    /* Signed out: cleared, and the count never asked. */
    await page.goto("/");
    await expect.poll(() => badgeLog(page)).toContain("clear");
    expect(reads).toBe(0);

    /* Signed in with no curator set up: still nothing asked (review). */
    await signIn(page);
    await expect(
      page.getByRole("button", { name: "Sign Out", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect.poll(() => badgeLog(page)).toContain("clear");
    expect(reads).toBe(0);

    expect((await testModel(page, true)).ok()).toBe(true);
    try {
      await page.reload();
      await expect.poll(() => badgeLog(page)).toContain(3);

      /* A decision on /curator reads it again: none left, the badge clears. */
      pending = 0;
      const before = reads;
      await page.evaluate(() =>
        window.dispatchEvent(new Event("curator-decided")),
      );
      await expect.poll(() => reads).toBeGreaterThan(before);
      await expect
        .poll(async () => (await badgeLog(page)).at(-1))
        .toBe("clear");
    } finally {
      await testModel(page, false);
    }
  });

  /*
   * 65f's f05: the homepage's "Waiting on you" says how many, from the same
   * count. A test model is on only so the curator's parts are offered;
   * nothing is asked of it.
   */
  test("the homepage's Waiting on you says how many wait", async ({ page }) => {
    const model = (on: boolean) => testModel(page, on);
    expect((await model(true)).ok()).toBe(true);
    try {
      await page.route("**/api/agent/waiting/count", (route) =>
        route.fulfill({ json: { pending: 3, runs: 2 } }),
      );
      await page.goto("/");
      await signIn(page);
      /* 66a: the link at the date line's end, without 65f's field. */
      const waiting = page.getByTestId("home-waiting");
      await expect(waiting).toHaveText("Waiting on you (3)");
      /* 66c: the waiting view; `/curator` itself opens on the ask. */
      await expect(waiting).toHaveAttribute("href", "/curator?show=waiting");
    } finally {
      await model(false);
    }
  });
});
