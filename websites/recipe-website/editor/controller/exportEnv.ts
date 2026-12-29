/**
 * The environment the editor's export build runs with: the owner's settings,
 * baked into the static site at build time (PR 2b `SITE_THEME`, PR 13
 * `SITE_FOOTER_NOTE` / `SITE_CONTACT`, U6 `SITE_HOUSE_INVENTORY`, `ROOT_URL`). The
 * export layout and pages read these through `common/config/site.ts` and
 * `common/controller/secondaryInventory.ts`; absent, each falls back to its
 * built-in default.
 *
 * Pure apart from `readSavedInventory`, so the guard test can pin the U6 rule
 * both ways: with `shareInventoryOnExport` off — the default — the saved
 * inventory is never even read, and the variable is set empty; on, the
 * snapshot is exactly the saved list.
 */
import type { Theme } from "@discontent/component-library/theming";
import type { ContactLinks } from "recipe-website-common/config/site";
import {
  TIME_ZONE_ENV,
  YEAR_PAGES_ENV,
} from "recipe-website-common/config/yearPages";
import { PRODUCE_REGION_ENV } from "recipe-website-common/config/produceRegion";
import { SITE_ADDRESS_ENV } from "recipe-website-common/config/siteAddress";
import { HOUSE_INVENTORY_ENV } from "recipe-website-common/controller/secondaryInventory";
import { parseRegion } from "recipe-website-common/util/produceSeasons";
import {
  parseTimeZone,
  systemTimeZone,
} from "recipe-website-common/util/timeZone";

export interface ExportEnvSettings {
  theme?: Theme;
  footerNote?: string;
  contact?: ContactLinks;
  /** The public site's own address, for shared links and the sitemap. */
  siteAddress?: string;
  /** U6: share the operator's saved inventory on the export (off by default). */
  shareInventoryOnExport?: boolean;
  /** Put `/year/<year>` on the export (off by default). */
  shareYearOnExport?: boolean;
  /** The owner's time zone; this machine's without it. */
  timeZone?: string;
  /** Whose seasons `/in-season` shows; the default region without it. */
  region?: string;
}

export async function exportBuildEnv(
  settings: ExportEnvSettings,
  readSavedInventory: () => Promise<string[]>,
): Promise<Record<string, string>> {
  const env: Record<string, string> = {};
  if (settings.theme) env.SITE_THEME = JSON.stringify(settings.theme);
  if (settings.footerNote) env.SITE_FOOTER_NOTE = settings.footerNote;
  if (settings.siteAddress) env[SITE_ADDRESS_ENV] = settings.siteAddress;
  if (settings.contact) env.SITE_CONTACT = JSON.stringify(settings.contact);
  /*
   * Always set, so off is off: the build inherits the editor's environment
   * (execa extends `process.env`), and an empty value reads as no snapshot.
   */
  env[HOUSE_INVENTORY_ENV] = "";
  if (settings.shareInventoryOnExport === true) {
    const items = await readSavedInventory();
    if (items.length > 0) env[HOUSE_INVENTORY_ENV] = JSON.stringify(items);
  }
  /* Always set, for the same reason. */
  env[YEAR_PAGES_ENV] = settings.shareYearOnExport === true ? "1" : "";
  env[TIME_ZONE_ENV] = parseTimeZone(settings.timeZone) ?? systemTimeZone();
  env[PRODUCE_REGION_ENV] = parseRegion(settings.region) ?? "";
  return env;
}
