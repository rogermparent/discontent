/**
 * 66d: this build's stamp — the commit and when it was built, set once by
 * `next.config.mjs` (`NEXT_PUBLIC_BUILD_STAMP`) and inlined at build time.
 * The service worker is registered with it and `/app-version` answers it.
 */
export const BUILD_STAMP: string = process.env.NEXT_PUBLIC_BUILD_STAMP || "dev";
