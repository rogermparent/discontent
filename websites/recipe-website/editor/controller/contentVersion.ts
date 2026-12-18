/**
 * This site's content version (67r): `readContentStamp` over the registry.
 * It changes on every write to any index — so a browser that fetched
 * `/search/all`, `/search/groups`, `/search/terms` or
 * `/search/ingredients` can ask `GET /search/version` whether its copy is
 * still current, for the price of about twenty `stat`s, and fetch the
 * documents again only when the answer moved.
 */
import { readContentStamp } from "@discontent/cms/lmdb/contentStamp";
import { recipeContentTypes } from "./contentTypes";

export function currentContentVersion(contentDirectory?: string): string {
  return readContentStamp(recipeContentTypes, contentDirectory);
}
