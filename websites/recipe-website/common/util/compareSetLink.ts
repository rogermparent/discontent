/**
 * The curator's Compare job with recipes picked already, from `/search`, the
 * side-by-side page or a comparison being changed:
 * `/curator?job=compare&r=a,b,c&of=millionaire%20shortbread`. It opens on the
 * set to check, and opening it starts nothing.
 */

/** The most recipes one comparison takes. */
export const COMPARE_SET_MAX = 24;
export const COMPARE_SET_MIN = 2;

/** `/compare`'s own name for the recipes (`COMPARE_PARAM`). */
const PICKS_PARAM = "r";
const OF_PARAM = "of";
const OF_MAX = 80;

export function compareSetHref(
  slugs: readonly string[],
  subject?: string,
): string {
  const params = [
    "job=compare",
    ...(slugs.length > 0
      ? [`${PICKS_PARAM}=${slugs.map(encodeURIComponent).join(",")}`]
      : []),
    ...(subject ? [`${OF_PARAM}=${encodeURIComponent(subject)}`] : []),
  ];
  return `/curator?${params.join("&")}`;
}

export function compareSetFrom(params: {
  get: (name: string) => string | null;
}): { slugs: string[]; subject: string } {
  const slugs = (params.get(PICKS_PARAM) ?? "")
    .split(",")
    .map((slug) => slug.trim())
    .filter((slug) => slug && !/^\.|[/\\\0]/.test(slug));
  return {
    slugs: [...new Set(slugs)].slice(0, COMPARE_SET_MAX),
    subject: (params.get(OF_PARAM) ?? "").trim().slice(0, OF_MAX),
  };
}
