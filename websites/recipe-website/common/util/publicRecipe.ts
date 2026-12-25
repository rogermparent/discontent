/** A recipe's address on the public site. */
export function publicRecipeUrl(
  address: string,
  slug: string,
  /** What the page should open with: `scale`, `pick`, `fill`. */
  query = new URLSearchParams(),
): string {
  const search = query.toString();
  return `${address}/recipe/${encodeURIComponent(slug)}${search && `?${search}`}`;
}
