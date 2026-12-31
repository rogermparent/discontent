import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * The editor over the example site (`scripts/example.ts`), made new for each
 * run in `test-site`. The specs share it, so they run in turn.
 */
const PORT = 3035;
const BUILD = !!process.env.PLAYWRIGHT_BUILD;

export default defineConfig({
  testDir: "./playwright",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: [
      "rm -rf test-site",
      "pnpm example test-site",
      ...(BUILD ? ["pnpm build"] : []),
      `next ${BUILD ? "start" : "dev"} --port ${PORT}`,
    ].join(" && "),
    url: `http://localhost:${PORT}/login`,
    timeout: 300_000,
    reuseExistingServer: false,
    env: {
      TEST_MODE: "1",
      AUTH_SECRET: "only-for-the-tests-0123456789abcdef",
      CONTENT_DIRECTORY: join(__dirname, "test-site/content"),
      SETTINGS_DIRECTORY: join(__dirname, "test-site/private"),
    },
  },
});
