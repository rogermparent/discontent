import slugify from "@sindresorhus/slugify";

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
 * (`slugCandidates`, its own module so a client form that only proposes
 * never bundles the frozen key's table).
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
