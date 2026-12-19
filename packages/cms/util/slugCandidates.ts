import { proposeSlug } from "./proposeSlug";
import { slugKey } from "./slugKey";

/**
 * The slugs something named `name` may already be stored under, most
 * likely first: today's proposal, then the frozen key every slug made
 * before slugify 4 equals. For lookups that guess a stored slug from a
 * name (an import finding its earlier copy, a typed dish on a plan) —
 * never for a create, which takes the proposal alone.
 */
export function slugCandidates(name: string | undefined | null): string[] {
  const text = name ?? "";
  return [...new Set([proposeSlug(text), slugKey(text)])].filter(Boolean);
}
