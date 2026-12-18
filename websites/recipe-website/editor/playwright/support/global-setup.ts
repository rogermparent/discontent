import { request, type FullConfig } from "@playwright/test";
import { workerPort } from "./workers";

// Runs after Playwright's `webServer` is up (whether freshly started or reused).
// Fingerprints the server actually answering on the test port and fails loudly
// if it isn't the recipe editor test app — e.g. when another app is already
// listening on the same port and gets reused.
//
// The fingerprint is the editor-only test-mode route `/settings/
// test-invalidate-cache` (see the `resetData` fixture in support/test.ts). A
// foreign app won't expose it, so a non-ok response means the wrong server.
//
// 66t2: every worker's server, one per port from PLAYWRIGHT_PORT up
// (`workers.ts`).
async function globalSetup(config: FullConfig) {
  const fingerprint = "/settings/test-invalidate-cache";
  for (let slot = 0; slot < config.workers; slot++) {
    const baseURL = `http://localhost:${workerPort(slot)}`;
    const context = await request.newContext({ baseURL });
    try {
      const response = await context.get(fingerprint);
      if (!response.ok()) {
        throw new Error(
          `Expected the recipe editor test app on ${baseURL} but got a different ` +
            `server (GET ${fingerprint} → ${response.status()}) — is another app ` +
            `on this port? Set PLAYWRIGHT_PORT or stop the other server.`,
        );
      }
    } finally {
      await context.dispose();
    }
  }
}

export default globalSetup;
