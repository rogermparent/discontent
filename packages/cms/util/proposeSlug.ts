import slugify from "@sindresorhus/slugify";
import { slugKey } from "./slugKey";

/** Lowercase letters and digits in hyphen-separated runs: every engine slug. */
const SLUG_SHAPE = /^[a-z\d]+(?:-[a-z\d]+)*$/;

/**
 * A slug for something **new**: a recipe, group, featured entry or page
 * being created, or one renamed on purpose. The npm `@sindresorhus/slugify`
 * makes it, and an upgrade may change what it makes — that is fine, because
 * the slug it proposes is then stored as the item's identity and never
 * derived again (dependency wave 2e).
 *
 * Never use it to *find* something by name or to key a tag: that is
 * `slugKey`, which is frozen. A name-to-stored-slug guess tries both
 * (`slugCandidates`).
 */
export function proposeSlug(text: string | undefined | null): string {
  const value = text ?? "";
  /* Already a slug — a stored one sent back, or one typed as a slug — is
   * taken as it is: whatever the generator, it never moves one. */
  if (SLUG_SHAPE.test(value)) return value;
  return slugify(value);
}

/**
 * The slug an update saves under: the stored one, unless a *different* slug
 * was typed (an explicit rename, proposed from what was typed). A blank
 * slug, or the stored slug sent back as it is, keeps the identity verbatim —
 * so a save never moves an item because the name changed or the generator
 * did.
 */
export function keepOrProposeSlug(
  requested: string | undefined | null,
  current: string,
): string {
  const typed = requested?.trim();
  if (!typed || typed === current) return current;
  return proposeSlug(typed);
}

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
