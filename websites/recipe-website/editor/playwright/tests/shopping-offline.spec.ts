import type { Page } from "@playwright/test";
import { test, expect } from "../support/test";
import { fillSignInForm } from "../support/helpers";

/*
 * Epic 64b/64d: the installed app offline — the service worker keeps the
 * list's page, the device keeps the list and an outbox of changes, and the
 * changes sync back when the connection returns, the newer change winning.
 *
 * Production only (`e2e-start`): the worker is never registered under
 * `next dev`. The suite blocks service workers; this file allows them.
 */
test.use({ serviceWorkers: "allow" });

test.skip(
  !process.env.PLAYWRIGHT_BUILD,
  "the service worker runs against a production build (e2e-start)",
);

const rows = (page: Page) => page.getByTestId("shopping-row");

async function listReady(page: Page) {
  await expect(page.getByTestId("shopping-page")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
}

/** The server's list, as text, by the signed-in context's own cookies. */
async function serverItems(page: Page) {
  const response = await page.request.get("/api/shopping");
  expect(response.ok()).toBe(true);
  const body = (await response.json()) as {
    items: { id: string; text: string; checked?: boolean }[];
  };
  return body.items;
}

/**
 * Signed in, three typed lines on the list, `/shopping` open under the
 * service worker and kept in its cache.
 */
async function openControlled(page: Page) {
  await page.goto("/shopping");
  await fillSignInForm(page);
  await listReady(page);
  const added = await page.request.post("/api/shopping", {
    data: { items: ["eggs", "milk", "flour"] },
  });
  expect(added.ok()).toBe(true);
  await page.evaluate(() => navigator.serviceWorker.ready);
  /* The first load was not the worker's: this one goes through it. */
  await page.reload();
  await listReady(page);
  await expect
    .poll(() =>
      page.evaluate(async () => Boolean(await caches.match("/shopping"))),
    )
    .toBe(true);
  await expect(rows(page)).toHaveCount(3);
}

test.describe("The shopping list offline", () => {
  test.beforeEach(async ({ resetData, initializeContentGit }) => {
    await resetData("shopping");
    await initializeContentGit();
  });

  test("works offline across a reload, and syncs back when online", async ({
    page,
    context,
  }) => {
    await openControlled(page);

    await context.setOffline(true);
    /* The page itself comes from the worker's cache. */
    await page.reload();
    await listReady(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByTestId("shopping-offline")).toContainText("Offline");

    await page.getByLabel("eggs", { exact: true }).check();
    const box = page.getByTestId("shopping-add");
    await box.fill("tortillas");
    await box.press("Enter");
    await expect(page.getByLabel("tortillas", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Options for flour" }).click();
    await page.getByRole("button", { name: "Remove from list" }).click();
    await expect(page.getByLabel("flour", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("shopping-offline")).toContainText(
      "3 changes kept on this device",
    );

    /* Closed and opened again, still offline: the device kept it all. */
    await page.reload();
    await listReady(page);
    await expect(page.getByLabel("eggs", { exact: true })).toBeChecked();
    await expect(page.getByLabel("tortillas", { exact: true })).toBeVisible();
    await expect(page.getByLabel("flour", { exact: true })).toHaveCount(0);

    await context.setOffline(false);
    await expect
      .poll(async () =>
        (await serverItems(page))
          .map((item) => `${item.text}${item.checked ? " ✓" : ""}`)
          .sort(),
      )
      .toEqual(["eggs ✓", "milk", "tortillas"]);
    await expect(page.getByTestId("shopping-offline")).toHaveCount(0);
  });

  test("the newer change wins: older offline changes are skipped and named", async ({
    page,
    context,
  }) => {
    await openControlled(page);
    const before = await serverItems(page);
    const id = (text: string) => before.find((item) => item.text === text)!.id;

    await context.setOffline(true);
    await page.getByLabel("milk", { exact: true }).check();
    await page.getByLabel("eggs", { exact: true }).check();

    /*
     * Meanwhile another device, online (the API, from the test runner —
     * offline emulation is this browser's), ticks milk and unticks it again:
     * a change newer than this device's tick. And it removes the eggs.
     */
    const other = await page.request.patch("/api/shopping", {
      data: { check: [id("milk")] },
    });
    expect(other.ok()).toBe(true);
    const unticked = await page.request.patch("/api/shopping", {
      data: { uncheck: [id("milk")], remove: [id("eggs")] },
    });
    expect(unticked.ok()).toBe(true);

    await context.setOffline(false);
    const note = page.getByTestId("shopping-couldnt-apply");
    await expect(note).toContainText(
      "Couldn't apply 2 changes made on this device: milk (changed later on another device); eggs (no longer on the list).",
    );
    /* The newer untick stands; the eggs stay removed. */
    await expect
      .poll(async () =>
        (await serverItems(page))
          .map((item) => `${item.text}${item.checked ? " ✓" : ""}`)
          .sort(),
      )
      .toEqual(["flour", "milk"]);
    await expect(page.getByLabel("milk", { exact: true })).not.toBeChecked();
    await note.getByRole("button", { name: "Dismiss" }).click();
    await expect(note).toHaveCount(0);
  });

  test("another page offline shows the offline page, and a soft navigation falls back to the kept page", async ({
    page,
    context,
  }) => {
    await openControlled(page);
    await page.goto("/");
    await expect
      .poll(() => page.evaluate(async () => Boolean(await caches.match("/"))))
      .toBe(true);

    await context.setOffline(true);
    /* A link followed in the app: Next's fetch fails, a full load follows. */
    await page.goto("/");
    await page
      .getByRole("link", { name: /^Shopping/ })
      .first()
      .click();
    await listReady(page);
    await expect(rows(page)).toHaveCount(3);

    await page.goto("/settings");
    await expect(page.getByTestId("offline-page")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "You're offline" }),
    ).toBeVisible();
  });

  test("updates reach the app: the worker, manifest and pages are no-cache, static files immutable", async ({
    page,
  }) => {
    await page.goto("/");
    const sw = await page.request.get("/sw.js?build=x");
    expect(sw.headers()["cache-control"]).toContain("no-cache");
    expect(sw.headers()["service-worker-allowed"]).toBe("/");
    const manifest = await page.request.get("/manifest.webmanifest");
    expect(manifest.headers()["cache-control"]).toMatch(/no-cache|no-store/);
    const version = await page.request.get("/api/version");
    expect(version.headers()["cache-control"]).toBe("no-store");
    const { build } = (await version.json()) as { build: string };
    expect(build).toMatch(/\S/);
    const script = await page
      .locator('script[src^="/_next/static/"]')
      .first()
      .getAttribute("src");
    const asset = await page.request.get(script!);
    expect(asset.headers()["cache-control"]).toContain("immutable");
    /* The worker in charge is this build's. */
    await page.evaluate(() => navigator.serviceWorker.ready);
    const url = await page.evaluate(
      async () => (await navigator.serviceWorker.ready).active?.scriptURL,
    );
    expect(url).toContain(`build=${encodeURIComponent(build)}`);
  });
});
