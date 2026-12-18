import { defineConfig, devices } from "@playwright/test";

/*
 * 66d: the static export's own suite — the reader site built from a fixture
 * and served as files (`playwright/export/serve-export.mjs`), so what runs is
 * what a static host serves: the manifest, the service worker, offline pages
 * and the browser's own shopping lists.
 *
 *   pnpm exec playwright test -c playwright.export.config.ts   (from `editor/`)
 *
 * Its own config, not a project of `playwright.config.ts`: that one starts
 * the editor, which these specs never touch. Always a production build —
 * a service worker caches only real, hashed files (64b).
 */
const PORT = Number(process.env.PLAYWRIGHT_EXPORT_PORT) || 3029;

export default defineConfig({
  testDir: "./playwright/export",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }], ["list"]]
    : [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      /* 42b's budget, as the editor's config explains. */
      threshold: 0.2,
      maxDiffPixels: 100,
      scale: "css",
    },
  },
  snapshotPathTemplate:
    "{testDir}/__screenshots__/{testFilePath}/{arg}{-projectName}{ext}",
  use: {
    baseURL: `http://localhost:${PORT}`,
    colorScheme: "light",
    /* The worker is what these specs test. */
    serviceWorkers: "allow",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    actionTimeout: 10_000,
  },
  projects: [
    {
      name: "export",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "node playwright/export/serve-export.mjs",
    url: `http://localhost:${PORT}/app-version`,
    /* A build as well as a boot. */
    timeout: 300_000,
    reuseExistingServer: false,
    env: { PLAYWRIGHT_EXPORT_PORT: String(PORT) },
  },
});
