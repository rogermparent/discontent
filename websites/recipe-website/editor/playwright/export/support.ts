import { existsSync, readFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";

/** `serve-export.mjs`'s builds: `out` is served, the other waits beside it. */
const TEST_ROOT = resolve(__dirname, "..", "..", "test-export");

/** Which build is served: "a" or "b" (its `.playwright-export` stamp). */
export function servedBuild(): string {
  const marker = readFileSync(
    resolve(TEST_ROOT, "out", ".playwright-export"),
    "utf8",
  );
  return /^test-(\w+)/.exec(marker)?.[1] ?? "";
}

/**
 * 66d review: "deploy" build `name` — swap its folder in as the one `serve`
 * answers from. The served folder is read per request, so the next fetch
 * sees the other build, as after a real deploy.
 */
export function serveBuild(name: "a" | "b"): void {
  const current = servedBuild();
  if (current === name) return;
  const waiting = resolve(TEST_ROOT, `build-${name}`);
  if (!existsSync(waiting)) throw new Error(`No build ${name} to serve`);
  renameSync(resolve(TEST_ROOT, "out"), resolve(TEST_ROOT, `build-${current}`));
  renameSync(waiting, resolve(TEST_ROOT, "out"));
}

/** What `/app-version` says now. */
export async function hostBuild(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const response = await fetch("/app-version", { cache: "no-store" });
    return ((await response.json()) as { build: string }).build;
  });
}

/** The build of the worker controlling `page`, or "" when none does. */
export async function controllerBuild(page: Page): Promise<string> {
  return page.evaluate(() => {
    const url = navigator.serviceWorker.controller?.scriptURL;
    return url ? (new URL(url).searchParams.get("build") ?? "") : "";
  });
}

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
