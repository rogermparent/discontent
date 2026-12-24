import type { MetadataRoute } from "next";
import getPages from "@discontent/pages-collection/controller/data/readIndex";
import { siteAddress } from "recipe-website-common/config/siteAddress";
import { readAllGroupIds } from "recipe-website-common/controller/data/readGroupPages";
import { readHolidaySlugs } from "recipe-website-common/controller/data/readHolidays";
import { readAllRecipeIds } from "recipe-website-common/controller/data/readRecipePages";
import { readTermPageSlugs } from "recipe-website-common/controller/data/readTermPage";

export const dynamic = "force-static";

/** The pages with no item behind them that a reader might arrive at. */
const SECTIONS = ["/", "/recipes", "/groups", "/holidays", "/drinks", "/tags"];

/**
 * `/sitemap.xml`: every page worth finding, once. Left out are the second
 * addresses of a page (features, aliases, former slugs, numbered lists), the
 * reader's own (bookmarks, shopping) and the tools (search, make, suggest).
 * A sitemap's addresses must be whole, so without a site address it is empty.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const address = siteAddress();
  if (!address) return [];
  const [recipes, groups, tags, holidays, { pages }] = await Promise.all([
    readAllRecipeIds(),
    readAllGroupIds(),
    readTermPageSlugs(),
    readHolidaySlugs(),
    getPages(),
  ]);
  return [
    ...SECTIONS,
    ...recipes.map((slug) => `/recipe/${slug}`),
    ...groups.map((slug) => `/group/${slug}`),
    ...holidays.filter((slug) => slug !== "_").map((s) => `/holidays/${s}`),
    ...tags.map((slug) => `/tags/${slug}`),
    ...(pages ?? []).map(({ slug }) => `/${slug}`),
  ].map((path) => ({ url: new URL(path, address).href }));
}
