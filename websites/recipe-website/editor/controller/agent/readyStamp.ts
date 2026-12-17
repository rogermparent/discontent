/**
 * 65i2: what a held "get it ready to cook" update (`recipe_update`) was held
 * against, and its check at the review — the 56c rule for a replace, for a
 * recipe: a Save of a recipe that changed since its run writes nothing.
 *
 * The stamp is a digest of the fields the update's patch replaces — the
 * ingredient lines, the steps, the prep and the cook time — so an edit to
 * any of them (a line added, a step reworded, a group laid by hand, a time
 * filled in) fails the Save, and a change elsewhere (a tag, the picture)
 * does not.
 */
import { createHash } from "node:crypto";
import type { CurationContext } from "../curation/context";
import { getRecipe } from "../curation/recipes";

/** The fields a ready update replaces, as the stored recipe has them. */
export interface ReadyFields {
  ingredients?: unknown;
  instructions?: unknown;
  prepTime?: unknown;
  cookTime?: unknown;
}

/** JSON with every object's keys in order, so a re-read compares equal. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, each]) => each !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([key, each]) => `${JSON.stringify(key)}:${canonical(each)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** The stamp of `recipe`'s ready fields (an empty time is 0). */
export function readyFingerprint(recipe: ReadyFields): string {
  const time = (value: unknown) =>
    typeof value === "number" && value > 0 ? value : 0;
  return createHash("sha256")
    .update(
      canonical([
        recipe.ingredients ?? [],
        recipe.instructions ?? [],
        time(recipe.prepTime),
        time(recipe.cookTime),
      ]),
    )
    .digest("hex")
    .slice(0, 24);
}

/**
 * Why a held ready update must not run — its recipe is gone, or its ready
 * fields changed since the run held it — or `undefined` to run it.
 */
export async function readyRecipeChanged(
  ctx: CurationContext,
  slug: string,
  expected: string,
): Promise<string | undefined> {
  let recipe: ReadyFields & { name?: string };
  try {
    recipe = (await getRecipe(ctx, slug)).recipe;
  } catch {
    return `The recipe ${slug} is not there any more (renamed or deleted since this run), so nothing was written; ask again.`;
  }
  if (readyFingerprint(recipe) === expected) return undefined;
  return `${recipe.name ? `“${recipe.name}”` : `The recipe ${slug}`} changed since this run (its ingredients, steps or times), so nothing was written; ask again.`;
}
