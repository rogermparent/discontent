/**
 * A recipe's address on the public site, and whether it is there yet: the
 * site changes only when it is published, so a recipe written since has no
 * page, and a link to it would open nothing.
 */

export function publicRecipeUrl(
  address: string,
  slug: string,
  /** What the page should open with: `scale`, `pick`, `fill`. */
  query = new URLSearchParams(),
): string {
  const search = query.toString();
  return `${address}/recipe/${encodeURIComponent(slug)}${search && `?${search}`}`;
}

/** What the public site answered. */
export type PublicRecipeState = "live" | "missing" | "unknown";

const ASK_MS = 8_000;

/** Asked from this browser, as whoever gets the link will. */
export async function askPublicRecipe(
  address: string,
  slug: string,
): Promise<PublicRecipeState> {
  try {
    const response = await fetch(publicRecipeUrl(address, slug), {
      cache: "no-cache",
      credentials: "omit",
      signal: AbortSignal.timeout(ASK_MS),
    });
    if (response.status === 404 || response.status === 410) return "missing";
    if (!response.ok) return "unknown";
    /* A host may answer a missing page with another one and a 200: only a
       recipe's own page has the recipe data search engines read. */
    return /"@type":\s*"Recipe"/.test(await response.text())
      ? "live"
      : "missing";
  } catch {
    return "unknown";
  }
}
