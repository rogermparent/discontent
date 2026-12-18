import { getSiteConfig } from "recipe-website-common/config/site";

/**
 * The installed reader app's names (66d): the site's own title
 * (`NEXT_PUBLIC_SITE_TITLE`, "Recipe Book" by default) — not the editor's
 * "Recipe Editor", so the two read apart on a home screen that has both.
 * A home-screen label fits about 12 characters, so a longer title gives
 * "Recipes" as the short name.
 */
export const SHORT_NAME_MAX = 12;

export function appNames(): { name: string; shortName: string } {
  const { title } = getSiteConfig();
  const name = title.trim() || "Recipe Book";
  return {
    name,
    shortName: name.length <= SHORT_NAME_MAX ? name : "Recipes",
  };
}
