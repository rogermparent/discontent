import { expect, type Page } from "@playwright/test";

/**
 * How far the page is wider than the screen, and what makes it so.
 *
 * Against `clientWidth`, never `window.innerWidth`: a phone's browser zooms a
 * too-wide page out until it fits, and `innerWidth` grows with it, so
 * `scrollWidth - innerWidth` reads 0 on a page that is too wide.
 */
export async function pageOverflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const clipped = (element: Element) => {
      const position = getComputedStyle(element).position;
      if (position === "fixed") return true;
      /* An absolute box is clipped only from its containing block up. */
      let skip = position === "absolute";
      for (let up = element.parentElement; up; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (skip && style.position === "static") continue;
        skip = style.position === "absolute";
        if (up === document.body || up === document.documentElement) break;
        if (style.position === "fixed") return true;
        if (style.overflowX !== "visible") return true;
      }
      return false;
    };
    return {
      by: document.documentElement.scrollWidth - width,
      body: document.body.getBoundingClientRect().width - width,
      wide: [...document.body.querySelectorAll("*")]
        .filter(
          (element) =>
            element.getBoundingClientRect().right > width + 1 &&
            !clipped(element),
        )
        .slice(0, 8)
        .map(
          (element) =>
            `${element.tagName.toLowerCase()}.${String(element.getAttribute("class") ?? "").slice(0, 60)} → ${Math.round(element.getBoundingClientRect().right)}`,
        ),
    };
  });
}

/**
 * The page is the screen's width; a failure names what is wider. Soft, so a
 * test that opens several pages reports every one that is too wide.
 */
export async function expectPageFits(page: Page, what: string) {
  await expect
    .configure({ soft: true })
    .poll(
      async () => {
        const { by, body, wide } = await pageOverflow(page);
        return by > 0 || body > 0.5 ? { by, body, wide } : "fits";
      },
      { message: `${what} is no wider than the screen`, timeout: 3_000 },
    )
    .toBe("fits");
}
