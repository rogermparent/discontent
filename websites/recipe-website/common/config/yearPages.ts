import { parseTimeZone } from "../util/timeZone";

/**
 * Whether the public site has the year pages (`/year/<year>`): the owner's
 * "Put the year pages on the public site", off by default. The editor's Build
 * sets the variable for the export (`controller/exportEnv.ts`); anything but
 * `1`, or no variable, is off. The editor's own pages never read it: they are
 * for whoever is signed in, always.
 */
export const YEAR_PAGES_ENV = "SITE_YEAR_PAGES";

export function yearPagesPublic(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[YEAR_PAGES_ENV] === "1";
}

/**
 * The owner's time zone for the export's year pages: baked in by the editor's
 * Build, always, so the public pages count days as the editor's do. Without
 * it (a build by hand), the build machine's.
 */
export const TIME_ZONE_ENV = "SITE_TIME_ZONE";

export function exportTimeZone(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return parseTimeZone(env[TIME_ZONE_ENV]);
}
