import { slugKey } from "@discontent/cms/util/slugKey";

/**
 * The URL segment for a tag.
 *
 * Tags are free text — `normalizeTag` lowercases and collapses whitespace but
 * leaves spaces, slashes and punctuation — and a static export path segment can
 * carry none of those.
 *
 * Its own module, tiny and dependency-free, because both sides of the app need
 * it: the `recipesByTag` fold keys the stored value by it, and `tagSearchHref`
 * builds links with it from client components. Importing the aggregate config
 * to reach it would drag a server-side config into the client bundle.
 *
 * The mapping is lossy and deliberately not inverted — a tag page's display
 * label travels with its stored entry rather than being reconstructed from the
 * slug.
 *
 * The frozen `slugKey` (dependency wave 2e), never the npm slugify: the key
 * is derived on every read — the `/tags/<slug>` page, the index keys, a
 * term's identity — so a dependency upgrade must not move it.
 */
export function tagSlug(tag: string): string {
  return slugKey(tag);
}

export default tagSlug;
