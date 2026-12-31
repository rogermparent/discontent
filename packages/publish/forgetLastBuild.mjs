/*
 * The first step of a static site's `pnpm run build`: forget what the build
 * before it read.
 *
 *   node ../../../packages/publish/forgetLastBuild.mjs && next build
 *
 * `next build` keeps its data cache from one build to the next, and in a site
 * that is only ever built nothing expires it. So a second build made its lists
 * and its pages from the first one's content: a new recipe had a page and was
 * on no list, and a renamed one kept its old name. The rest of `.next/cache`
 * is the compiler's, and stays.
 */
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** @param {string} site The folder with the `next.config`. */
export function forgetLastBuild(site) {
  rmSync(join(site, ".next", "cache", "fetch-cache"), {
    recursive: true,
    force: true,
  });
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  forgetLastBuild(process.cwd());
}
