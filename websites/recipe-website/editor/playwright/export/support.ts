import { expect, type Page } from "@playwright/test";

/**
 * 66d: wait until the service worker controls `page` — installed, its shell
 * kept, activated and claiming the page (`clients.claim()`). From then on
 * every request the page makes goes through it.
 */
export async function waitForWorker(page: Page): Promise<string> {
  const script = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) =>
        navigator.serviceWorker.addEventListener("controllerchange", () =>
          resolve(),
        ),
      );
    }
    return reg.active?.scriptURL ?? "";
  });
  return script;
}

/** Whether `path` is in the worker's cache `name` (`sw.js`'s names). */
export async function isCached(
  page: Page,
  name: string,
  path: string,
): Promise<boolean> {
  return page.evaluate(
    async ([cacheName, url]) => {
      const cache = await caches.open(cacheName);
      return Boolean(await cache.match(url));
    },
    [name, path] as const,
  );
}

/** Poll until `path` is in cache `name`: the worker keeps pages after answering. */
export async function expectCached(
  page: Page,
  name: string,
  path: string,
): Promise<void> {
  await expect
    .poll(() => isCached(page, name, path), { timeout: 15_000 })
    .toBe(true);
}
