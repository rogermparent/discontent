import { defineConfig, devices } from "@playwright/test";
import { resolve } from "node:path";
import {
  workerDir,
  workerDirName,
  workerPort,
} from "./playwright/support/workers";

const BUILD = !!process.env.PLAYWRIGHT_BUILD;
/*
 * 66t2: a `.next` built already — CI's shards unpack the one
 * `recipe-build` made — so BUILD mode only starts it. Without BUILD it
 * means nothing.
 */
const PREBUILT = BUILD && !!process.env.PLAYWRIGHT_PREBUILT;
/*
 * 66t2: Playwright workers, each with its own server and state
 * (`support/workers.ts`). Files stay the unit (`fullyParallel: false`): a
 * file's tests run in order on one worker, as they always did. More than
 * one needs a built `.next` to start (PREBUILT): n `next build`s at once
 * would write over each other, and `next dev` keeps one server to a
 * directory.
 */
const WORKERS = Number(process.env.PLAYWRIGHT_WORKERS) || 1;
if (WORKERS > 1 && !PREBUILT) {
  throw new Error(
    "PLAYWRIGHT_WORKERS > 1 needs a built editor: run `pnpm build`, then " +
      "PLAYWRIGHT_BUILD=1 PLAYWRIGHT_PREBUILT=1 (playwright.config.ts, 66t2).",
  );
}

/** The editor server for one worker slot (66t2, `support/workers.ts`). */
function server(slot: number) {
  const port = workerPort(slot);
  const jobs = workerDir("jobs", slot);
  return {
    /*
     * `pnpm build` first in BUILD mode. All three configs in this repo — this
     * one, portfolio's and the cms demo's — carried the identical defect:
     * `PLAYWRIGHT_BUILD=1` switched to `next start`, which serves whatever
     * `.next` is on disk, and nothing ever ran `next build`. So `e2e-start`
     * either failed outright on a clean checkout or, worse, silently tested a
     * stale build — which in the demo produced two runs at two different
     * commits failing identically. Fixed in all three at once: leaving two of
     * three is how it comes back.
     */
    command: PREBUILT
      ? "pnpm start:test"
      : BUILD
        ? "pnpm build && pnpm start:test"
        : "pnpm dev:test",
    url: `http://localhost:${port}`,
    /* BUILD now covers a build as well as a boot. */
    timeout: BUILD ? 300_000 : 120_000,
    /*
     * Never reuse when a production build was asked for: adopting a server left
     * on this port would throw the build away and report dev results as a
     * production run. See the demo's config for the incident.
     */
    reuseExistingServer: !process.env.CI && !BUILD,
    /*
     * No local model in the suite (epic 36, T18), even in a checkout whose
     * `editor/.env` sets one: Playwright spawns with `{...process.env,
     * ...env}`, and `@next/env` never overrides a variable already set, `""`
     * included — so the form's toggle, the Tools card, the visual baselines
     * and the fixtures' auto-mode imports all see "not configured". A dev
     * server reused from outside (`reuseExistingServer`) keeps its own env.
     */
    env: {
      /*
       * 66t2: this slot's port (`start:test` and `dev:test` read it) and
       * state (`support/workers.ts`). Slot 0's are the names one server
       * always used.
       */
      PLAYWRIGHT_PORT: String(port),
      TEST_CONTENT_DIR_NAME: workerDirName("content", slot),
      SETTINGS_DIRECTORY: workerDir("settings", slot),
      /* 69x: the editor is dark by default; the suite's light-scheme
       * screenshots predate that, so its servers follow the system. */
      RECIPE_DEFAULT_COLOR_MODE: "system",
      RECIPE_LLM_URL: "",
      /* 38g: nor the Claude API — `anthropic` turns on with a key alone,
       * and would send a stand-in Claude's request shape. */
      RECIPE_LLM_API: "",
      RECIPE_LLM_API_KEY: "",
      /* 48-close: nor the curator's second model, Claude beside a local
       * one — an `editor/.env` with the key would offer it, and the
       * curator spec expects it shown disabled. */
      RECIPE_LLM_CLAUDE_API_KEY: "",
      RECIPE_LLM_CLAUDE_MODEL: "",
      /* 51d: nor the curator's own local model — the picker would offer a
       * second local model; `curator-intents.spec` turns one on through
       * `/settings/test-llm?…&agent=`. */
      RECIPE_AGENT_MODEL: "",
      /* 38e: nor a vision model — `photo-import.spec` turns one on through
       * `/settings/test-llm?vision=`, read by its loopback stand-in. */
      RECIPE_LLM_VISION_MODEL: "",
      /* 47g: nor a local model asked what each step uses —
       * `fill-uses.spec` opts its stand-in in through `&uses=1`. */
      RECIPE_LLM_USES: "",
      /* 61a: Auto's look for a transcription process reads no real
       * `/proc` (a directory that does not exist reads as none running). */
      RECIPE_PROC_DIR: resolve(jobs, "no-proc"),
      /* 62i: nor this machine's GPU — 62b's fit check reads no real card
       * (Docker shows the host's `/sys/class/drm`, 62b's trap): a missing
       * directory has no counters, so no load is checked, as on CI.
       * `curator-gpu-full.spec` writes a full card here for its own test. */
      RECIPE_DRM_DIR: resolve(jobs, "drm"),
      /*
       * Epic 37: the server's import jobs go to `test-jobs`, beside
       * `test-content` — never `editor/jobs/`, even when `editor/.env`
       * names a jobs directory.
       */
      RECIPE_JOBS_DIR: jobs,
      /*
       * 37b: and its queue inside it — never the machine's
       * (`~/.cache/discontent/queue`), even when `editor/.env` names one —
       * with no GPU hooks, so an e2e import never waits behind a real one or
       * pauses a real GPU program.
       */
      RECIPE_QUEUE_DIR: resolve(jobs, "queue"),
      RECIPE_GPU_ACQUIRE_CMD: "",
      RECIPE_GPU_RELEASE_CMD: "",
      /*
       * 38b: the form's Save downloads an imported recipe's image on the
       * site's queue, the polite gap after the last request there. A few
       * `new-recipe` fixtures name a real host's image (kingarthurbaking.com),
       * saved test after test, which would wait 15 s each — so the gap is 0
       * here, as it is under vitest (`test/setupTests.js`). Loopback, which
       * every other fixture uses, is never paced.
       */
      RECIPE_POLITE_GAP_MS: "0",
      /*
       * 44d: nor a search service — the curator's head says whether web
       * search is on, and its baselines must not depend on `editor/.env`;
       * no spec ever reaches a real SearXNG.
       */
      RECIPE_SEARCH_URL: "",
      /* The bar's own server (`controller/bar/`) stays on this machine, on
       * any free port: several of these editors run side by side. */
      RECIPE_BAR_HOST: "127.0.0.1",
      RECIPE_BAR_PORT: "0",
      /*
       * 46a: the importer's SSRF guard refuses loopback, so the fixture
       * pages this server serves itself (`/uploads/*.html`) are let through
       * — this server's own host and port, exactly, and nothing else. The
       * guard reads it under `TEST_MODE` only (`controller/urlGuard.ts`);
       * `test/urlGuard.test.ts` checks no production path sets it.
       */
      RECIPE_TEST_FETCH_ALLOW: `localhost:${port},127.0.0.1:${port}`,
      /*
       * And the guard's own DNS lookup answers every name with a public
       * documentation address: in the Playwright image a lookup takes ~5 s,
       * and the guard's on top of `fetch`'s own pushed a fixture's real
       * image host (kingarthurbaking.com) and yt-dlp's YouTube URL past the
       * specs' 10 s request timeouts. `fetch` still resolves for real.
       */
      RECIPE_TEST_DNS: "*=203.0.113.10",
    },
  };
}

export default defineConfig({
  testDir: "./playwright",
  globalSetup: "./playwright/support/global-setup.ts",
  fullyParallel: false,
  workers: WORKERS,
  /*
   * 66t1: two, not one. In the six green main runs before it, a test needed
   * both retries once (mirrors-card.spec, failed twice then passed), so one
   * retry would have turned a main run red. A retried pass no longer hides:
   * the merge job lists each in the run's summary (README, "CI shards and
   * flaky tests").
   */
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }], ["list"]]
    : [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      /*
       * 42b: an absolute pixel budget, not a ratio. `maxDiffPixelRatio: 0.02`
       * passed all 50 baselines that no longer matched their pages (41d2,
       * Tp1): 2 % of a 1280×3300 page is 84 000 px, and a redrawn input
       * border is ~500. Measured in CI's image against the committed
       * baselines, 3× in build and 3× in dev mode, every capture is within
       * 1 px at threshold 0 except the edit form's resampled preview image
       * (its own allowance in visual.spec.ts). 100 px still fails 48 of
       * those 50; the two it passes moved only text antialiasing.
       * `threshold` is pixelmatch's default, spelled out. Never set a
       * `maxDiffPixelRatio` beside these, here or per call: Playwright then
       * takes the smaller of the two budgets.
       */
      threshold: 0.2,
      maxDiffPixels: 100,
      scale: "css",
      /* 42b: hides `next dev`'s badge; see the file. */
      stylePath: "./playwright/support/screenshot.css",
    },
  },
  snapshotPathTemplate:
    "{testDir}/__screenshots__/{testFilePath}/{arg}{-projectName}{ext}",
  use: {
    /*
     * Slot 0's. Each worker's own is `support/test.ts`'s `baseURL`
     * fixture (66t2).
     */
    baseURL: `http://localhost:${workerPort(0)}`,
    // The app's default colour mode is "System"; Playwright already emulates
    // light, but pin it explicitly so visual baselines can't drift light/dark.
    colorScheme: "light",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 10_000,
    /*
     * 64b: no service worker unless a spec asks for one
     * (`test.use({ serviceWorkers: "allow" })`, `pwa-offline.spec`). Under
     * TEST_MODE a production build registers the editor's worker on
     * loopback; `page.route` does not see a request the worker answers, and
     * every spec before 64b was written without one.
     */
    serviceWorkers: "block",
  },
  projects: [
    {
      name: "setup",
      testDir: "./playwright/tests",
      testMatch: /\.auth\.setup\.ts$/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "e2e",
      testDir: "./playwright/tests",
      grepInvert: /@mobile/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "mobile",
      testDir: "./playwright/tests",
      grep: /@mobile/,
      use: { ...devices["Pixel 5"] },
    },
    {
      name: "generators",
      testDir: "./playwright/fixture-generators",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  /*
   * 66t2: one server per worker, each on its own port and state
   * (`support/workers.ts`).
   */
  webServer: Array.from({ length: WORKERS }, (_, slot) => server(slot)),
});
