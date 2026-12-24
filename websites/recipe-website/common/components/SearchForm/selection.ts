/**
 * `/search`'s Select mode (65j): the rules under the selection — the URL hash
 * it lives in, what a new search leaves in it, the order a new group takes,
 * and the name a new group is offered. Pure, so a test can pin them; the
 * component (`SearchSelect.tsx`) only wires them to the page.
 */

/** The hash key: `#select` is Select on with nothing picked, `#select=a,b` two picks. */
const KEY = "select";

/** The most picks a hash is read for (the rest are left off). */
export const MAX_HASH_PARTS = 500;
/** The longest slug a hash may name. */
export const MAX_SLUG_LENGTH = 200;

export interface SelectHash {
  active: boolean;
  slugs: string[];
}

/**
 * Read a location hash. Anything that isn't ours is Select off, and a slug is
 * kept only if it could be one (lowercase words and hyphens), so a hand-edited
 * hash can't put markup or a path into the page.
 */
export function parseSelectHash(hash: string): SelectHash {
  const body = hash.startsWith("#") ? hash.slice(1) : hash;
  if (body !== KEY && !body.startsWith(`${KEY}=`)) {
    return { active: false, slugs: [] };
  }
  const list = body.slice(KEY.length + 1);
  /* Bounded: a hand-made hash can't make the page parse a novel. */
  const seen = new Set<string>();
  for (const part of list.split(",", MAX_HASH_PARTS)) {
    if (part.length > MAX_SLUG_LENGTH * 3) continue;
    let slug: string;
    try {
      slug = decodeURIComponent(part).trim();
    } catch {
      continue;
    }
    if (slug.length <= MAX_SLUG_LENGTH && /^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      seen.add(slug);
    }
  }
  const slugs = [...seen];
  return { active: true, slugs };
}

/** The hash for a state: `""` (none at all) when Select is off. */
export function formatSelectHash(state: SelectHash): string {
  if (!state.active) return "";
  return state.slugs.length === 0
    ? `#${KEY}`
    : `#${KEY}=${state.slugs.map(encodeURIComponent).join(",")}`;
}

/** Add `slug` if it isn't picked, take it away if it is; order of picking kept. */
export function toggleSlug(slugs: readonly string[], slug: string): string[] {
  return slugs.includes(slug)
    ? slugs.filter((s) => s !== slug)
    : [...slugs, slug];
}

/** `add` joined onto `slugs`, each once. */
export function addSlugs(
  slugs: readonly string[],
  add: readonly string[],
): string[] {
  const out = [...slugs];
  for (const slug of add) if (!out.includes(slug)) out.push(slug);
  return out;
}

/**
 * The picks that are still recipes. A new search keeps every pick (71d), so
 * a set can be gathered over several; only one whose recipe is gone from the
 * corpus (deleted, renamed, or a hand-made hash) is dropped. The same array
 * back when nothing went, so a state setter can skip the render.
 */
export function keepExisting(
  slugs: string[],
  corpus: ReadonlySet<string>,
): string[] {
  const kept = slugs.filter((slug) => corpus.has(slug));
  return kept.length === slugs.length ? slugs : kept;
}

/** How many picks the results don't show ("5 selected · 2 not in this search"). */
export function hiddenCount(
  slugs: readonly string[],
  results: readonly string[],
): number {
  const shown = new Set(results);
  return slugs.filter((slug) => !shown.has(slug)).length;
}

/** A term page's **Select** (71d): the same query on `/search`, Select on. */
export function selectHref(searchHref: string): string {
  return `${searchHref}${formatSelectHash({ active: true, slugs: [] })}`;
}

/**
 * The order a new group's items take: "in the order shown". The cards on the
 * page first, top to bottom (`onPage`, which bands may order differently from
 * the ranking), then any pick not on the page — one past the reveal — in the
 * results' own order (`results`), then the picks of earlier searches, in the
 * order picked.
 */
export function orderPicks(
  slugs: readonly string[],
  onPage: readonly string[],
  results: readonly string[],
): string[] {
  const picked = new Set(slugs);
  const out: string[] = [];
  const take = (slug: string) => {
    if (picked.has(slug) && !out.includes(slug)) out.push(slug);
  };
  onPage.forEach(take);
  results.forEach(take);
  slugs.forEach(take);
  return out;
}

/**
 * The name "Make a group" offers: the query's own words, first letter up
 * ("linzer" → "Linzer"); when the query is only terms, the term's label
 * (`tag:linzer` → "Linzer"). Blank when there is neither.
 */
export function groupNameFromQuery(text: string, termLabel?: string): string {
  const words = text.replace(/\s+/g, " ").trim().replace(/^"|"$/g, "");
  if (words) return words.charAt(0).toUpperCase() + words.slice(1);
  const label = termLabel?.trim() ?? "";
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : "";
}

/** "1 recipe", "3 recipes". */
export function recipeCount(n: number): string {
  return `${n} ${n === 1 ? "recipe" : "recipes"}`;
}
