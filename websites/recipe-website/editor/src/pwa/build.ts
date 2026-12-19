/**
 * 64b: this build's stamp — the commit, when it was built and a random
 * suffix, set once by `next.config.mjs` (`NEXT_PUBLIC_BUILD_STAMP`, from
 * `RECIPE_EDITOR_BUILD_STAMP` when the build sets one) and inlined at build time.
 * The service worker is registered with it (`/sw.js?build=…`) and
 * `/api/version` answers it.
 */
export const BUILD_STAMP: string = process.env.NEXT_PUBLIC_BUILD_STAMP || "dev";
