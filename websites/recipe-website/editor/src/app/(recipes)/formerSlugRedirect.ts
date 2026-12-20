import { notFound, permanentRedirect } from "next/navigation";
import {
  currentGroupSlug,
  currentRecipeSlug,
} from "recipe-website-common/controller/data/readFormerSlugs";

type Search = Record<string, string | string[] | undefined>;

/** `?a=1&b=2` from a page's search params, or `""`. */
function queryOf(search: Search | undefined): string {
  if (!search) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (one !== undefined) params.append(key, one);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * What a recipe or group page answers when no item lives at its slug: a
 * permanent redirect (308) to the item that was renamed away from it — the
 * same sub-page (`/edit`), the same query (`?pick=`, `?mode=cook`) — or a
 * 404 when the slug was never anyone's.
 *
 * Called in `generateMetadata` and the page alike: either may run first,
 * and both must agree. No `loading.tsx` wraps these routes, so the redirect
 * is thrown before anything streams and is a real HTTP 308 (the Next docs'
 * `permanentRedirect`: in a streamed response it becomes a meta tag).
 */
export async function recipeMovedOrNotFound(
  slug: string,
  { suffix = "", search }: { suffix?: string; search?: Search } = {},
): Promise<never> {
  const to = await currentRecipeSlug(slug);
  if (to) permanentRedirect(`/recipe/${to}${suffix}${queryOf(search)}`);
  notFound();
}

/** `recipeMovedOrNotFound` for `/group/<slug>`. */
export async function groupMovedOrNotFound(
  slug: string,
  { suffix = "", search }: { suffix?: string; search?: Search } = {},
): Promise<never> {
  const to = await currentGroupSlug(slug);
  if (to) permanentRedirect(`/group/${to}${suffix}${queryOf(search)}`);
  notFound();
}
