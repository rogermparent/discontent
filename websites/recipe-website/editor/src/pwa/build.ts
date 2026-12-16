/**
 * 64b: this build's stamp — the commit and when it was built, set once by
 * `next.config.mjs` (`NEXT_PUBLIC_BUILD_STAMP`, from `RECIPE_BUILD_STAMP`
 * or git) and inlined at build time. The service worker is registered with
 * it, `/api/version` answers it, and Settings shows it.
 */
export const BUILD_STAMP: string = process.env.NEXT_PUBLIC_BUILD_STAMP || "dev";
