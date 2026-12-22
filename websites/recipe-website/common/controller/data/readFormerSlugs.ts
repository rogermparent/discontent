import { createCachedAggregateRead } from "@discontent/cms/aggregates/next/cachedReads";
import { formerSlugsAggregate } from "@discontent/cms/content/formerSlugs";
import { groupContentConfig } from "../groupContentConfig";
import { recipeContentConfig } from "../recipeContentConfig";

/**
 * The cached former-slug lookups (the engine's `former-slugs` aggregate,
 * former slug → current slug), shared by the editor and the export.
 *
 * A page that finds no item at its slug asks here before it answers 404: the
 * editor redirects permanently, the export writes a page that sends the
 * reader on. `null` from the read (never folded) is no former slugs.
 *
 * Built at module scope so the `React.cache` wrapper inside survives long
 * enough to dedupe, as `readGroupsByRecipe.ts` explains.
 */
export const recipeFormerSlugReads = createCachedAggregateRead({
  config: recipeContentConfig,
  aggregateConfig: formerSlugsAggregate,
});

export const groupFormerSlugReads = createCachedAggregateRead({
  config: groupContentConfig,
  aggregateConfig: formerSlugsAggregate,
});

function lookup(map: Record<string, string> | null, slug: string) {
  return map && Object.prototype.hasOwnProperty.call(map, slug)
    ? map[slug]
    : undefined;
}

/** The recipe that was once at `slug`, by its current slug, if any. */
export async function currentRecipeSlug(
  slug: string,
): Promise<string | undefined> {
  return lookup(await recipeFormerSlugReads.read(), slug);
}

/** The group that was once at `slug`, by its current slug, if any. */
export async function currentGroupSlug(
  slug: string,
): Promise<string | undefined> {
  return lookup(await groupFormerSlugReads.read(), slug);
}

/** Every former recipe slug and where it goes now. */
export async function allRecipeFormerSlugs(): Promise<Record<string, string>> {
  return (await recipeFormerSlugReads.read()) ?? {};
}

/** Every former group slug and where it goes now. */
export async function allGroupFormerSlugs(): Promise<Record<string, string>> {
  return (await groupFormerSlugReads.read()) ?? {};
}
