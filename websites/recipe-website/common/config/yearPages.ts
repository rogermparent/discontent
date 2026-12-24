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
