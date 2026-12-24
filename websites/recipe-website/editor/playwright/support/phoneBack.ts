import type { Page } from "@playwright/test";

/**
 * What an Android phone's Back sends the page: the browser's own request to
 * close whatever is open (`CloseWatcher`). Chromium on a desktop makes the
 * same request from an Escape that no script has taken, so this presses one
 * that no script sees. With nothing open a phone would leave the page; here
 * nothing happens.
 */
export async function pressPhoneBack(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.addEventListener(
      "keydown",
      (event) => event.stopImmediatePropagation(),
      { capture: true, once: true },
    ),
  );
  await page.keyboard.press("Escape");
}
