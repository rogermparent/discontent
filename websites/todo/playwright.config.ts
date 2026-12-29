import { defineConfig, devices } from "@playwright/test";

/**
 * Two apps, one for each person's copy of the example week, as
 * `two-copies.ts` runs them for a look, and one that people sign in to. On a
 * phone, which is what it is for.
 */
const PORT = 3015;
const BUILD = !!process.env.PLAYWRIGHT_BUILD;

export default defineConfig({
  testDir: "./playwright",
  /* The specs change the same two copies. */
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `pnpm exec tsx scripts/two-copies.ts test-copies --fresh --port=${PORT}${BUILD ? "" : " --dev"}`,
      url: `http://localhost:${PORT + 1}`,
      /* A build as well as a boot. */
      timeout: BUILD ? 300_000 : 120_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
    },
    /* Started once the one before it answers, so on the build it made. */
    ...(BUILD
      ? [
          {
            command: "pnpm exec tsx playwright/signed-in.ts 3017",
            url: "http://localhost:3017/login",
            timeout: 60_000,
            reuseExistingServer: false,
            gracefulShutdown: { signal: "SIGTERM" as const, timeout: 5_000 },
          },
        ]
      : []),
  ],
});
