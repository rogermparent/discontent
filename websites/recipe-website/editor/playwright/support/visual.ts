import { expect, type Locator, type Page } from "@playwright/test";

export interface SnapshotOptions {
  fullPage?: boolean;
  mask?: Locator[];
  clip?: { x: number; y: number; width: number; height: number };
  /** A page-specific allowance over the config's `maxDiffPixels`; say why. */
  maxDiffPixels?: number;
}

async function waitForReady(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    await Promise.all(
      Array.from(document.images).map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener("load", () => resolve(), { once: true });
              img.addEventListener("error", () => resolve(), { once: true });
            }),
      ),
    );
  });
}

/**
 * The day the homepage baselines were drawn: Wednesday 18 November 2026,
 * noon. Since 48e the homepage reads the browser's day (the date line's
 * width follows the day's name; until 66a Tonight also said "the weekend"
 * on Friday and Saturday), so a homepage snapshot pins the browser's clock to it with
 * `page.clock.setFixedTime(BASELINE_DAY)` before the first `goto`, or CI
 * fails every Friday and Saturday (found 2026-11-20).
 */
export const BASELINE_DAY = new Date(2026, 10, 18, 12);

/**
 * Give a masked, server-stamped time a fixed width (54d). A mask covers its
 * element's box, so the box must not follow the text: "Nov 30, 09:40 PM"
 * and "Dec 1, 02:40 AM" differ by a character, and on 1 December 2026 that
 * moved the curator's run line past the tolerance. Use it for a time stamped
 * when the test ran (a run, a commit made by the server) that no fixture or
 * frozen browser clock can pin; pin the date itself wherever one can. The
 * width must hold the longest form ("Sep 30, 12:40 PM" is 16 characters).
 */
export async function fixWidth(
  page: Page,
  selector: string,
  width = "20ch",
): Promise<void> {
  await page.addStyleTag({
    content: `${selector}{display:inline-block;width:${width}}`,
  });
}

/**
 * "Ready by" left out of a picture that is about something else on the
 * page. `ready-by.spec.ts` covers what it says, where it sits and how it fits.
 */
export async function withoutReadyBy(page: Page): Promise<void> {
  await expect(page.getByTestId("ready-by")).toBeVisible();
  await page.addStyleTag({
    content: "[data-testid='ready-by'] { display: none !important; }",
  });
}

/**
 * The shopping list's Rewind button left out of a picture of the list, the same
 * way. `shopping-rewind.spec.ts` covers what it says, where it sits and how it
 * fits.
 */
export async function withoutRewind(page: Page): Promise<void> {
  const button = page.getByRole("link", { name: "Rewind", exact: true });
  await expect(button).toBeVisible();
  await page.addStyleTag({
    content: "a[href^='/shopping/rewind'] { display: none !important; }",
  });
  await expect(button).toBeHidden();
}

function defaultMasks(page: Page): Locator[] {
  return [
    page.locator("time"),
    page.locator("[data-testid='commit-hash']"),
    page.locator("[data-testid='recipe-date']"),
    /* Sync & upkeep's "Today · Wed 18 Nov": the server's day (48d). */
    page.locator("[data-testid='commit-day']"),
  ];
}

/**
 * The homepage's date line fills in after hydration (the reader's own day),
 * so a snapshot taken first sees an empty `<time>` (55 b02, 56d). Wait for
 * its text; the `<time>` itself stays masked in the screenshot.
 */
export async function waitForTodayLine(page: Page): Promise<void> {
  await expect(page.getByTestId("today-line").locator("time")).not.toHaveText(
    /^\s*$/,
  );
}

export async function snapshotPage(
  page: Page,
  name: string,
  opts: SnapshotOptions = {},
): Promise<void> {
  await waitForReady(page);
  const options: Record<string, unknown> = {
    fullPage: opts.fullPage ?? true,
    mask: [...defaultMasks(page), ...(opts.mask ?? [])],
  };
  if (opts.clip) options.clip = opts.clip;
  if (opts.maxDiffPixels !== undefined)
    options.maxDiffPixels = opts.maxDiffPixels;
  await expect(page).toHaveScreenshot(name, options);
}

export async function snapshotLocator(
  locator: Locator,
  name: string,
  opts: Omit<SnapshotOptions, "fullPage" | "clip"> & {
    /**
     * Go on after a picture that differs, so what the test checks next is
     * checked too. The test still fails.
     */
    soft?: boolean;
  } = {},
): Promise<void> {
  await waitForReady(locator.page());
  const options: Record<string, unknown> = {
    mask: [...defaultMasks(locator.page()), ...(opts.mask ?? [])],
  };
  if (opts.maxDiffPixels !== undefined)
    options.maxDiffPixels = opts.maxDiffPixels;
  await (opts.soft ? expect.soft(locator) : expect(locator)).toHaveScreenshot(
    name,
    options,
  );
}
