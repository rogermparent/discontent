import {
  DEFAULT_REGION,
  parseRegion,
  type RegionKey,
} from "../util/produceSeasons";

/**
 * Whose seasons the public site's `/in-season` shows: the owner's region
 * (Settings › Site details), baked in by the editor's Build
 * (`controller/exportEnv.ts`). Without one, the default.
 */
export const PRODUCE_REGION_ENV = "SITE_PRODUCE_REGION";

export function exportRegion(
  env: Record<string, string | undefined> = process.env,
): RegionKey {
  return parseRegion(env[PRODUCE_REGION_ENV]) ?? DEFAULT_REGION;
}
