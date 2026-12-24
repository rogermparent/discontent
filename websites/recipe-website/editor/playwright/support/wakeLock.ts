import type { Page } from "@playwright/test";

/** A browser that can't keep its screen on: Shop shows no button for it. */
export async function noWakeLock(page: Page) {
  await page.addInitScript(() => {
    delete (Navigator.prototype as { wakeLock?: unknown }).wakeLock;
  });
}

/**
 * A stand-in Screen Wake Lock that logs requests and releases;
 * `__wakeDrop()` lets every lock go, as the browser does when the page hides.
 */
export async function stubWakeLock(page: Page) {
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
