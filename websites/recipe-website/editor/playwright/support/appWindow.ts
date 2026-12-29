import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";

export type Launcher = {
  /** The page takes launches: its shell has started. */
  ready(): boolean;
  launch(url: string): void;
  /** "Open in app": the live page moves from a tab into the app window. */
  becomeApp(): void;
  /** The person hides the window's title bar, or shows it again. */
  titleBar(given: boolean): void;
};

/**
 * Every page of the context is an installed app's window: `matchMedia`
 * answers as one does, and `launchQueue`, which only an installed app is
 * given, has a stand-in.
 */
export async function asApp(context: BrowserContext) {
  await context.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    /* `next dev`'s badge sits on the notice's buttons. */
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none }";
      document.documentElement.append(style);
    });
    /* The title bar is the app's while this is so (`launcher.titleBar`). */
    const overlay = Object.assign(new EventTarget(), { matches: false });
    /* `?tab` starts as a browser tab. */
    let app = !location.search.includes("tab");
    const browser = Object.assign(new EventTarget(), { matches: !app });
    window.matchMedia = (query: string) =>
      query === "(display-mode: standalone)"
        ? real(app ? "all" : "not all")
        : query === "(display-mode: browser)"
          ? (browser as unknown as MediaQueryList)
          : query === "(display-mode: window-controls-overlay)"
            ? (overlay as unknown as MediaQueryList)
            : real(query);
    let consumer: ((params: { targetURL: string }) => void) | undefined;
    /* A getter with no setter: assigning to it throws. */
    Object.defineProperty(window, "launchQueue", {
      configurable: true,
      value: {
        setConsumer(next: typeof consumer) {
          consumer = next;
        },
      },
    });
    Object.assign(window, {
      launcher: {
        ready: () => consumer !== undefined,
        launch(url: string) {
          consumer?.({ targetURL: new URL(url, location.href).href });
        },
        titleBar(given: boolean) {
          overlay.matches = given;
          overlay.dispatchEvent(new Event("change"));
        },
        becomeApp() {
          app = true;
          browser.matches = false;
          browser.dispatchEvent(new Event("change"));
        },
      },
    });
  });
}

export async function launch(page: Page, url: string) {
  await page.waitForFunction(() =>
    (window as unknown as { launcher: Launcher }).launcher.ready(),
  );
  await page.evaluate(
    (to) => (window as unknown as { launcher: Launcher }).launcher.launch(to),
    url,
  );
}

/** The shell has started here: it writes its record as it does. */
export async function shellReady(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => sessionStorage.getItem("recipe-shell:pages")),
    )
    .toBeTruthy();
}

/** The window's tabs (70e), in the strip a desktop-wide window shows. */
export const tabs = (page: Page) =>
  page.getByTestId("tab-strip").getByTestId("tab");

/** One tab's own button, by what it is called. */
export const tab = (page: Page, name: RegExp) =>
  tabs(page).locator("button[title]").filter({ hasText: name });

/** The tabs as they read: "title | address", the live one's "This page". */
export const tabRows = (page: Page): Promise<string[]> =>
  tabs(page).evaluateAll((all) =>
    all.map((one) => {
      const button = one.querySelector("button[title]")!;
      const [title, url] = button.getAttribute("title")!.split("\n");
      return `${title} | ${button.hasAttribute("aria-current") ? "This page" : url}`;
    }),
  );

/** The app's own menu on a link (70i). */
export const linkMenu = (page: Page) => page.getByTestId("link-menu");
export const menuRow = (page: Page, name: string) =>
  linkMenu(page).getByRole("button", { name, exact: true });

/**
 * A finger held on `target` until `held` is so, then lifted. Android asks for
 * the menu while the finger is down. Headless Chromium on Linux may not, for
 * a touch sent over CDP: then the event Android sends stands in.
 */
export async function hold(
  page: Page,
  target: Locator,
  held: () => Promise<void>,
) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing to hold");
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.evaluate(() => {
    delete document.documentElement.dataset.menuAsked;
    const asked = () => {
      document.documentElement.dataset.menuAsked = "";
    };
    window.addEventListener("contextmenu", asked, {
      once: true,
      capture: true,
    });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [point],
  });
  const real = await page
    .waitForFunction(
      () => "menuAsked" in document.documentElement.dataset,
      null,
      { timeout: 1_500 },
    )
    .then(() => true)
    .catch(() => false);
  if (!real) {
    await page.evaluate(({ x, y }) => {
      document.elementFromPoint(x, y)?.dispatchEvent(
        new PointerEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: x,
          clientY: y,
          pointerType: "touch",
        }),
      );
    }, point);
  }
  test.info().annotations.push({
    type: "long press",
    description: real ? "the browser's own event" : "the stand-in",
  });
  await held();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}
