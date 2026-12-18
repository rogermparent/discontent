/** `path` with the query it was asked with (66c review: kept through the
 * sign-in, so a hand-off's ask survives it). */
export function withQuery(
  path: string,
  query: Record<string, string | string[] | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one !== undefined) search.append(key, one);
    }
  }
  const text = search.toString();
  return text ? `${path}?${text}` : path;
}
