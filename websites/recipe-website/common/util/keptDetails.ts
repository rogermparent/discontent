import type { Recipe } from "../controller/types";

/** A type's own fields, without its `[key: string]: unknown`. */
type Declared<T> = keyof {
  [K in keyof T as string extends K ? never : K]: T[K];
};

/**
 * Every field a recipe has, by the type: a field added to `Recipe` has to be
 * added here, or it would be put back after a person empties it.
 */
const RECIPE_FIELDS: Record<Declared<Recipe>, true> = {
  name: true,
  date: true,
  description: true,
  image: true,
  video: true,
  videoTimes: true,
  pageVideo: true,
  prepTime: true,
  cookTime: true,
  totalTime: true,
  recipeYield: true,
  ingredients: true,
  instructions: true,
  timelines: true,
  tags: true,
  source: true,
  drink: true,
  notes: true,
  nutrition: true,
  formerSlugs: true,
};

/** Never a detail: the engine's own mark, and the slug, a directory's name. */
const NOT_DETAILS = new Set(["schemaVersion", "slug"]);

/**
 * Whether a stored `nutrition` is a source page's label, which goes when the
 * recipe moves to another page. The oldest imports have a calorie note there
 * instead (`{calories: "270 calories"}`), which no page is behind.
 */
export function isPageLabel(nutrition: unknown): boolean {
  return (nutrition as { source?: unknown } | undefined)?.source === "page";
}

/**
 * What a stored recipe says that the editor has no field for (an older
 * import's `author`, `keywords`, `category`, `cuisine` and calorie note), as
 * it is stored. A write that builds the recipe anew lays these under it.
 *
 * Whole fields only: something unknown inside a step or an ingredient line is
 * not found here.
 */
export function keptDetails(
  stored: Recipe | null | undefined,
): Record<string, unknown> & Pick<Recipe, "nutrition"> {
  if (!stored) return {};
  const { nutrition } = stored;
  return {
    ...Object.fromEntries(
      Object.entries(stored).filter(
        ([key]) => !Object.hasOwn(RECIPE_FIELDS, key) && !NOT_DETAILS.has(key),
      ),
    ),
    ...(nutrition && !isPageLabel(nutrition) ? { nutrition } : {}),
  };
}
