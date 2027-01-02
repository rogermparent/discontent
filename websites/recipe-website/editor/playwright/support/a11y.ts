import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import {
  resolveThemeVarMaps,
  THEME_VARS_STORAGE_KEY,
  THEME_STORAGE_KEY,
  MODE_STORAGE_KEY,
  type Theme,
} from "@discontent/component-library/theming";

/**
 * Accessibility-sweep helpers.
 *
 * These lived inside `accessibility.spec.ts` as file-local functions. They moved
 * here when portfolio needed the same sweep, because the alternative was a third
 * copy of the same subtle localStorage seeding — and the subtlety is the whole
 * reason they exist.
 */

/**
 * The bar is WCAG 2.2 AA (epic 41f): axe's tags are per version, so 2.1's and
 * 2.2's own A/AA criteria (target size 2.5.8 among them) need their tags too.
 */
export const WCAG_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
];

export type Mode = "light" | "dark";

/**
 * Seed a visitor theme override + color mode before first paint, exactly the way
 * the app itself does: the resolved {light,dark} var maps and the Theme knobs in
 * localStorage (read by the pre-paint script and ThemeVarsProvider), the
 * next-themes mode key, and the emulated OS color scheme as a belt-and-suspenders
 * signal. Call before navigating.
 */
export async function seedTheme(
  page: Page,
  theme: Theme,
  mode: Mode,
): Promise<void> {
  await page.addInitScript(
    ([vars, themeStr, varsKey, themeKey, modeKey, modeVal]) => {
      localStorage.setItem(varsKey, vars);
      localStorage.setItem(themeKey, themeStr);
      localStorage.setItem(modeKey, modeVal);
    },
    [
      JSON.stringify(resolveThemeVarMaps(theme)),
      JSON.stringify(theme),
      THEME_VARS_STORAGE_KEY,
      THEME_STORAGE_KEY,
      MODE_STORAGE_KEY,
      mode,
    ] as const,
  );
  await page.emulateMedia({ colorScheme: mode });
}

/**
 * Assert the seeded mode actually took.
 *
 * Without this a mis-seed fails *silently*: the page renders in light mode, axe
 * passes, and the dark-mode sweep reports green while never having run.
 */
export async function expectMode(page: Page, mode: Mode): Promise<void> {
  if (mode === "dark") {
    await expect(page.locator("html")).toHaveClass(/dark/);
  } else {
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  }
}

/**
 * Selectors the page does not own, left out of every scan. YouTube's player
 * inside youtube-video-element's `<iframe>` is YouTube's markup: on
 * 2026-11-13 its `#movie_player` gained an `aria-label` on a role-less
 * `<div>` and failed every spec with a video, with nothing here changed.
 * The `<iframe>` itself is still named by `VideoPlayer` (46b).
 */
const THIRD_PARTY = ["youtube-video"];

/** Looks in a row, a frame apart, that must find nothing moving. */
const STILL_LOOKS = 3;

/**
 * Wait for the page's CSS transitions and animations to end (66t2). axe
 * reads colours as they are drawn, so a button still fading to its pressed
 * colour or a popover still fading in reads as a contrast it never rests
 * at: `color-contrast` failed at 3.25 and 4.25 in CI, then passed on the
 * retry (`my-days.spec`, the Make page's sweeps, `ask.spec`). An endless
 * one (a spinner) never ends, so it is left out.
 *
 * Still for `STILL_LOOKS` frames, not one: what a press changes can render
 * a frame after the text a test waited for (a button enabled again once its
 * answer is in), and its fade starts only then. The frames are Playwright's
 * own polling, so a spec with a paused clock waits the same.
 */
export async function settleAnimations(page: Page): Promise<void> {
  const looks = await page.evaluateHandle(() => ({ still: 0 }));
  await page.waitForFunction(
    ({ looks, enough }) => {
      const still = document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== "running" ||
            animation.effect?.getTiming().iterations === Infinity,
        );
      looks.still = still ? looks.still + 1 : 0;
      return looks.still >= enough;
    },
    { looks, enough: STILL_LOOKS },
  );
  await looks.dispose();
}

/**
 * No WCAG violations on the page, once its animations have settled: the one
 * way a spec scans with axe. A spec's own `new AxeBuilder` reads colours
 * mid-fade, and was the suite's most common false failure (four specs, 60
 * retries in the 147 runs to 2026-12-24).
 *
 * `include` scans only what those selectors hold; `exclude` leaves out
 * further selectors the page does not own, on top of `THIRD_PARTY`.
 * `disable` skips rules; `only` runs just those rules (target size with the
 * chrome released, 41f).
 */
export async function expectNoViolations(
  page: Page,
  {
    include = [],
    exclude = [],
    disable = [],
    only,
  }: {
    include?: string[];
    exclude?: string[];
    disable?: string[];
    only?: string[];
  } = {},
): Promise<void> {
  let builder = only
    ? new AxeBuilder({ page }).withRules(only)
    : new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (disable.length > 0) builder = builder.disableRules(disable);
  for (const selector of include) builder = builder.include(selector);
  for (const selector of [...THIRD_PARTY, ...exclude]) {
    builder = builder.exclude(selector);
  }
  await settleAnimations(page);
  const results = await builder.analyze();
  expect(results.violations).toEqual([]);
}

/**
 * `expectNoViolations` on a phone, wherever the page is scrolled: the pinned
 * tab bar half covers whatever straddles the fold, which axe's target-size
 * counts, so that rule alone runs with the chrome released (41f's Tf2).
 */
export async function expectNoViolationsScrolled(
  page: Page,
  within: { include?: string[] } = {},
): Promise<void> {
  await expectNoViolations(page, { ...within, disable: ["target-size"] });
  await page.evaluate(() => {
    document.documentElement.dataset.stickyChrome = "off";
  });
  await expectNoViolations(page, { ...within, only: ["target-size"] });
  await page.evaluate(() => {
    delete document.documentElement.dataset.stickyChrome;
  });
}
