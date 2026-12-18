import { existsSync } from "fs";
import { resolve } from "path";

/**
 * 66d review: the export's Playwright suite marks every build it makes with
 * `.playwright-export`. It builds into `editor/test-export/`, never the
 * export's `out/`, but an `out/` holding the marker (an older run's, a copy)
 * is a fixture site: Deploy refuses to publish it. A Build replaces `out/`
 * whole, marker and all.
 */
export const TEST_BUILD_MARKER = ".playwright-export";

/** Why Deploy refuses `<exportDirectory>/out`, or undefined to go ahead. */
export function testBuildRefusal(exportDirectory: string): string | undefined {
  const marker = resolve(
    /*turbopackIgnore: true*/ exportDirectory,
    "out",
    TEST_BUILD_MARKER,
  );
  if (!existsSync(/*turbopackIgnore: true*/ marker)) return undefined;
  return (
    "Not deployed: the export's out/ folder is a test build (it holds " +
    `${TEST_BUILD_MARKER}). Build the export again, then deploy.`
  );
}
