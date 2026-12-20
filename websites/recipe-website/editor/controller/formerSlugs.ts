/**
 * Former slugs at the editor's JSON API (the former-slug redirects): a GET of
 * `/api/recipe/<old>` or `/api/group/<old>` answers **308 Permanent
 * Redirect** to the item's current slug, as `/recipe/<old>` does.
 *
 * A redirect rather than a `redirectedFrom` field in the body: the recipe
 * GET's body is the bare item record and its shape is load-bearing (the
 * featured-recipe picker), and a status is what every HTTP client already
 * understands — `fetch` follows it, and the CLI's HTTP backend reads the
 * record it lands on. Only the GETs: a write to an old slug still answers
 * `not_found`, so nothing is ever written somewhere the caller did not name.
 *
 * Plain module, uncached (the engine's aggregate read, one LMDB key), so the
 * routes stay unit-testable.
 */
import { formerSlugOwner } from "@discontent/cms/content/formerSlugOwner";
import { groupContentConfig } from "recipe-website-common/controller/groupContentConfig";
import { recipeContentConfig } from "recipe-website-common/controller/recipeContentConfig";
import type { CurationContext } from "./curation/context";

/** The recipe now holding `slug` as a former slug, if any. */
export function movedRecipeSlug(
  ctx: CurationContext,
  slug: string,
): Promise<string | undefined> {
  return formerSlugOwner(recipeContentConfig, slug, ctx.contentDirectory);
}

/** The group now holding `slug` as a former slug, if any. */
export function movedGroupSlug(
  ctx: CurationContext,
  slug: string,
): Promise<string | undefined> {
  return formerSlugOwner(groupContentConfig, slug, ctx.contentDirectory);
}

/**
 * A 308 to `path` (same origin, relative `Location`: right behind a proxy
 * too), with the query the request carried.
 *
 * `Cache-Control: no-store`: a 308 is cacheable by default, and browsers
 * keep one indefinitely. A former slug can come back (a rename back,
 * `a → b → a`, or another item taking it with `reuseFormerSlug`), and a
 * cached `/a → /b` beside the server's `/b → /a` would loop.
 */
export function movedResponse(request: Request, path: string): Response {
  const { search } = new URL(request.url);
  return new Response(null, {
    status: 308,
    headers: { Location: `${path}${search}`, "Cache-Control": "no-store" },
  });
}
