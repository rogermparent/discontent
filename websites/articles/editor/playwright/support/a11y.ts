import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * WCAG 2.2 AA, headings in order, a page no wider than its window, and nothing
 * to press that reaches past the edges its page keeps to.
 */
export async function expectReadable(page: Page): Promise<void> {
  /* Colours are read as they are drawn: not in the middle of a fade. */
  await page.waitForFunction(() =>
    document.getAnimations().every(({ playState }) => playState !== "running"),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(violations).toEqual([]);

  const levels = await page
    .locator("h1, h2, h3, h4, h5, h6")
    .evaluateAll((all) => all.map(({ tagName }) => Number(tagName[1])));
  expect(levels.filter((level) => level === 1)).toHaveLength(1);
  expect(levels[0]).toBe(1);
  levels.forEach((level, at) => {
    if (at > 0)
      expect(level, levels.join()).toBeLessThanOrEqual(levels[at - 1] + 1);
  });

  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(over).toBeLessThanOrEqual(0);

  const past = await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return [];
    const box = main.getBoundingClientRect();
    const { paddingLeft, paddingRight } = getComputedStyle(main);
    const left = box.left + parseFloat(paddingLeft);
    const right = box.right - parseFloat(paddingRight);
    return [...main.querySelectorAll("a, button, input, select, textarea")]
      .filter((one) => !one.closest("[aria-hidden=true]"))
      .map((one) => ({ one, at: one.getBoundingClientRect() }))
      .filter(({ at }) => at.width > 1)
      .filter(({ at }) => at.left < left - 1 || at.right > right + 1)
      .map(
        ({ one, at }) => `${one.outerHTML.slice(0, 120)} ${at.right - right}`,
      );
  });
  expect(past).toEqual([]);
}
