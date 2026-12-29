import { SITE_ADDRESS_ENV } from "@discontent/publish/siteAddress";
import type { Settings } from "@/settings";

/**
 * The environment the export builds with: the owner's settings, which the
 * export has no store of its own to read. `common/config/site.ts` reads them
 * back, and `@discontent/publish/siteAddress` the address.
 */
export function exportBuildEnv({
  theme,
  posture,
  title,
  description,
  statement,
  intro,
  contactLinks,
  siteAddress,
}: Settings): Record<string, string> {
  const env: Record<string, string> = {};
  if (theme) env.SITE_THEME = JSON.stringify(theme);
  if (posture) env.SITE_LAYOUT = posture;
  if (title) env.NEXT_PUBLIC_SITE_TITLE = title;
  if (description) env.NEXT_PUBLIC_SITE_DESCRIPTION = description;
  if (statement) env.NEXT_PUBLIC_SITE_STATEMENT = statement;
  if (intro) env.SITE_INTRO = intro;
  if (contactLinks?.length) env.SITE_CONTACT = JSON.stringify(contactLinks);
  if (siteAddress) env[SITE_ADDRESS_ENV] = siteAddress;
  return env;
}
