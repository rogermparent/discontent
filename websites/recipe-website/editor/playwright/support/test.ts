import {
  test as base,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import * as tasks from "./tasks";
import { workerPort } from "./workers";

const CACHE_INVALIDATE_PATH = "/settings/test-invalidate-cache";
const HOLD_WRITES_PATH = "/settings/test-hold-writes";

/**
 * Replace `test-content` while the server writes nothing into it (41b,
 * 40-Tf5). `test-hold-writes` answers once the server's writes in flight —
 * whatever the previous test started and did not wait for — have finished,
 * and from then on its write gate refuses new writes (they fail rather than
 * land in the fixture going in); the cache invalidation after the reset,
 * naming the hold's id, releases it. Before this the reset raced those
 * writes: `ENOTEMPTY` on the removal, `EEXIST` on the copy, and a late file
 * kept in the next test's corpus.
 *
 * The release always runs. When the reset itself failed, its error is the
 * one thrown — a failing release does not mask it. Otherwise a release that
 * fails, or finds the hold already over (its 30 s limit), fails the reset:
 * the server may have written into `test-content` while it was replaced.
 */
export async function withWritesHeld(
  request: APIRequestContext,
  reset: () => Promise<void>,
): Promise<void> {
  const held = await request.get(HOLD_WRITES_PATH);
  if (!held.ok()) {
    throw new Error(
      `GET ${HOLD_WRITES_PATH} → ${held.status()}: ${await held.text()}`,
    );
  }
  const { hold } = (await held.json()) as { hold: string };
  let failed: { error: unknown } | null = null;
  try {
    await reset();
  } catch (error) {
    failed = { error };
  }
  const releasePath = `${CACHE_INVALIDATE_PATH}?hold=${encodeURIComponent(hold)}`;
  const released = await request.get(releasePath).catch((error: unknown) => {
    if (failed) return null;
    throw error;
  });
  if (failed) throw failed.error;
  if (!released?.ok()) {
    throw new Error(
      `GET ${releasePath} → ${released?.status()}: ${await released?.text()}`,
    );
  }
  const body = (await released.json()) as { released?: boolean };
  if (body.released !== true) {
    throw new Error(
      `The write hold ${hold} had ended before the reset finished (its 30 s limit, or a newer hold): the server may have written into test-content during the reset.`,
    );
  }
}

type Fixtures = {
  resetData: (fixture?: string) => Promise<void>;
  loadGitFixture: (fixture: string) => Promise<void>;
  initializeContentGit: (options?: { date?: string }) => Promise<void>;
  getContentGitLog: () => Promise<string[]>;
  copyFixtures: (fixtureName: string) => Promise<void>;
  createApiToken: (
    email?: string,
    name?: string,
    scope?: "read" | "write",
  ) => Promise<string>;
  revokeApiToken: (email?: string, name?: string) => Promise<number>;
  readFeaturedRecipeIndexDigest: () => Promise<string>;
  makeRecipeUnreadable: (slug: string) => Promise<void>;
  writeSettings: (settings: Record<string, unknown>) => Promise<void>;
  createBareRemote: (name?: string) => Promise<string>;
  addRemoteAndPush: (remoteUrl: string, name?: string) => Promise<void>;
  cloneFromRemote: (remoteUrl: string, name?: string) => Promise<string>;
  addRecipeInClone: (
    cloneDir: string,
    slug: string,
    name: string,
  ) => Promise<void>;
  editRecipeInClone: (
    cloneDir: string,
    slug: string,
    name: string,
  ) => Promise<void>;
  pushClone: (cloneDir: string) => Promise<void>;
  pushIntoContent: (slug: string, name: string) => Promise<void>;
  getRemoteLog: (remoteUrl: string) => Promise<string[]>;
  /** As if older code had built the indexes (epic 39, D1). */
  writeContentIndexVersion: (version: string) => Promise<void>;
};

/**
 * Wait until React has revealed every boundary the server streamed in
 * (66t2). Under `next start` a boundary that suspended on the server comes
 * later in the document as `<div hidden id="S:n">`, and React's `$RC` moves
 * it into place in batches, on an animation frame or a timer — after the
 * page's `load`. Until then the page holds the content twice, the fallback
 * on show and the real thing hidden, and the menus, search fields and
 * panels whose fallback is the same component meet a strict locator twice
 * (holidays.spec:214, ask.spec:424, make.spec:971 in CI). `next dev` sent
 * no such boundaries the suite ever met.
 */
export async function streamRevealed(page: Page): Promise<void> {
  await page.waitForFunction(
    () => !document.querySelector('div[hidden][id^="S:"]'),
  );
}

export const test = base.extend<Fixtures>({
  /*
   * 66t2: this worker's own server (`workers.ts`). Every page, `page.request`
   * and the `request` below resolve their paths against it.
   */
  baseURL: async ({}, use, testInfo) => {
    await use(`http://localhost:${workerPort(testInfo.parallelIndex)}`);
  },
  /*
   * The page, with a full load (`goto`, `reload`) done only once its
   * streamed boundaries are revealed (`streamRevealed`).
   */
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args) => {
      const response = await goto(...args);
      await streamRevealed(page);
      return response;
    };
    page.reload = async (...args) => {
      const response = await reload(...args);
      await streamRevealed(page);
      return response;
    };
    await use(page);
  },
  /*
   * Playwright's own `request`, minus connection reuse (40f). Every API
   * request context in a worker shares one keep-alive agent
   * (`playwright-core`'s `httpHappyEyeballsAgent`), so a request can go out
   * on a socket a test before left idle — just as the server's keep-alive
   * timeout (Node's 5 s, `next dev` and `next start` alike) closes it. That
   * is `read ECONNRESET` / `socket hang up` on the first request of a test,
   * `resetData`'s cache invalidation as often as not (4 CI retries in 60
   * runs). `Connection: close` keeps no socket to reuse; a loopback
   * handshake per request costs nothing.
   */
  request: async ({ playwright, baseURL }, use) => {
    const request = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { connection: "close" },
    });
    await use(request);
    await request.dispose();
  },
  resetData: async ({ request }, use) => {
    await use((fixture) =>
      withWritesHeld(request, () => tasks.resetData(fixture)),
    );
  },
  loadGitFixture: async ({ request }, use) => {
    await use((fixture) =>
      withWritesHeld(request, () => tasks.loadGitFixture(fixture)),
    );
  },
  initializeContentGit: async ({ request }, use) => {
    await use(async (options) => {
      await tasks.initializeContentGit(options);
      await request.get(CACHE_INVALIDATE_PATH);
    });
  },
  getContentGitLog: async ({}, use) => {
    await use(tasks.getContentGitLog);
  },
  copyFixtures: async ({}, use) => {
    await use(tasks.copyFixtures);
  },
  /*
   * No cache invalidation: a token is read per request straight off disk, so
   * there is nothing cached to expire. `resetData` recreates `users/`, so this
   * must be called after it.
   */
  createApiToken: async ({}, use) => {
    await use(tasks.createApiToken);
  },
  /* Same: the next request re-reads the user file, so nothing to expire. */
  revokeApiToken: async ({}, use) => {
    await use(tasks.revokeApiToken);
  },
  readFeaturedRecipeIndexDigest: async ({}, use) => {
    await use(tasks.readFeaturedRecipeIndexDigest);
  },
  makeRecipeUnreadable: async ({ request }, use) => {
    // Invalidated like `resetData`: this edits the content directory from
    // outside the app, so nothing has told the render cache the corpus moved.
    await use(async (slug) => {
      await tasks.makeRecipeUnreadable(slug);
      await request.get(CACHE_INVALIDATE_PATH);
    });
  },
  writeSettings: async ({ request }, use) => {
    await use(async (settings) => {
      await tasks.writeSettings(settings);
      await request.get(CACHE_INVALIDATE_PATH);
    });
  },
  createBareRemote: async ({}, use) => {
    await use(tasks.createBareRemote);
  },
  addRemoteAndPush: async ({ request }, use) => {
    await use(async (remoteUrl, name) => {
      await tasks.addRemoteAndPush(remoteUrl, name);
      await request.get(CACHE_INVALIDATE_PATH);
    });
  },
  cloneFromRemote: async ({}, use) => {
    await use(tasks.cloneFromRemote);
  },
  addRecipeInClone: async ({}, use) => {
    await use(tasks.addRecipeInClone);
  },
  editRecipeInClone: async ({}, use) => {
    await use(tasks.editRecipeInClone);
  },
  pushClone: async ({}, use) => {
    await use(tasks.pushClone);
  },
  /*
   * Deliberately *no* cache invalidation, unlike `makeRecipeUnreadable`: the
   * point is that the editor is not told, and the stale-index banner is how
   * it finds out (27b).
   */
  /* Read per request (`gitStatus`, the banner): nothing cached to expire. */
  writeContentIndexVersion: async ({}, use) => {
    await use(tasks.writeContentIndexVersion);
  },
  pushIntoContent: async ({}, use) => {
    await use(tasks.pushIntoContent);
  },
  getRemoteLog: async ({}, use) => {
    await use(tasks.getRemoteLog);
  },
});

export { expect } from "@playwright/test";
export type { Page, Locator } from "@playwright/test";
