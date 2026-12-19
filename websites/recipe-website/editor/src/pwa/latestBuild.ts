import { BUILD_STAMP } from "./build";

/*
 * 64b: the build `/api/version` says is running. Always this server's own
 * `BUILD_STAMP`, except under TEST_MODE, where `/settings/test-build`
 * can name another — how `pwa-offline.spec` deploys "a new build" without
 * building twice. The override lives on `globalThis`, as the editor role's
 * does (`recipe-website-common/config/role.ts`): route handlers are
 * separate bundles in one process.
 */
type BuildGlobal = typeof globalThis & {
  __recipeLatestBuildOverride?: string;
};

export function latestBuild(): string {
  if (process.env.TEST_MODE) {
    const override = (globalThis as BuildGlobal).__recipeLatestBuildOverride;
    if (override) return override;
  }
  return BUILD_STAMP;
}

/** TEST_MODE only (the route checks): `undefined` puts it back. */
export function setLatestBuildOverride(build: string | undefined): void {
  (globalThis as BuildGlobal).__recipeLatestBuildOverride = build;
}
