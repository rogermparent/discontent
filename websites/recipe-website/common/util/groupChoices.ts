/**
 * The recipe page's "Group" picker (51, Dg1): the groups a recipe may be
 * added to, as the server reads them from the group index, and the rules the
 * picker applies to them. Pure, so a test can pin them.
 */

export interface GroupChoice {
  slug: string;
  name: string;
  /** How many rows it has now. */
  itemCount: number;
  /** True when this recipe is already one of them (Dg2: shown, not pickable). */
  hasRecipe: boolean;
}

/** More groups than this and the picker shows a filter field (Dg1). */
export const GROUP_FILTER_THRESHOLD = 8;

/** The choices whose name or slug has every word of `query`, order kept. */
export function filterGroupChoices(
  choices: readonly GroupChoice[],
  query: string,
): GroupChoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...choices];
  return choices.filter((choice) => {
    const hay = `${choice.name} ${choice.slug}`.toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

/** "3 recipes", "1 recipe", "empty": a group's size, in a row. */
export function groupChoiceCount(itemCount: number): string {
  if (itemCount <= 0) return "empty";
  return `${itemCount} ${itemCount === 1 ? "item" : "items"}`;
}

/** Whether a group's rows already name `recipe` (a sub-group row never does). */
export function groupHasRecipe(
  items: ReadonlyArray<{ recipe?: string }> | undefined,
  recipe: string,
): boolean {
  return (items ?? []).some((item) => item.recipe === recipe);
}

/**
 * `/search`'s "Add to a group" (65j): which of `recipes` to append, in their
 * order, and which to skip because the group already names them (or they
 * came twice). A sub-group row never matches a recipe.
 */
export function recipesToAppend(
  items: ReadonlyArray<{ recipe?: string }> | undefined,
  recipes: readonly string[],
): { add: string[]; skipped: string[] } {
  const have = new Set(
    (items ?? [])
      .map((item) => item.recipe)
      .filter((slug): slug is string => Boolean(slug)),
  );
  const add: string[] = [];
  const skipped: string[] = [];
  for (const recipe of recipes) {
    if (have.has(recipe)) {
      if (!add.includes(recipe)) skipped.push(recipe);
      continue;
    }
    have.add(recipe);
    add.push(recipe);
  }
  return { add, skipped };
}

/**
 * The line after an add: "Added 2 to Linzer · 1 already in it", "All 3 were
 * already in Linzer".
 */
export function appendSummary(
  name: string,
  added: number,
  skipped: number,
): string {
  if (added === 0) {
    return skipped === 1
      ? `It was already in ${name}`
      : `All ${skipped} were already in ${name}`;
  }
  const head = `Added ${added} to ${name}`;
  return skipped > 0 ? `${head} · ${skipped} already in it` : head;
}
