import { photoProps } from "recipe-website-common/components/LibraryPages/photos";
import type { Library } from "recipe-website-common/library/library";
import { findGroup, findRecipe } from "recipe-website-common/library/views";
import { linkedRecipeSlugs } from "recipe-website-common/util/shoppingAdd";

/*
 * What a plan needs away from home that the library doesn't hold: the address
 * of a photo of the plan and of each recipe `/away` can open from it
 * (`docs/taken-plans.md`). Worked out from the library, which is what draws
 * them, so the two can't disagree.
 */

/** Wider than this a photo isn't kept (as a saved recipe's, `sw-routes.js`). */
const WIDEST = 2048;
/** A phone held upright, when the page can't say. */
const DEFAULT_NEED = 1080;

/**
 * The size of a photo to keep for a screen `need` pixels across: the smallest
 * that covers it, else the largest. The worker shows it for every other size.
 */
export function photoPath(
  of: "recipe" | "plan",
  slug: string,
  image: string,
  need: number = DEFAULT_NEED,
): string | undefined {
  const { srcSet, src } = photoProps({
    of,
    slug,
    image,
    alt: "",
    width: 580,
    height: 450,
    sizes: "100vw",
  });
  const sizes = String(srcSet ?? "")
    .split(/,\s+/)
    .map((candidate) => {
      const [path, width] = candidate.trim().split(/\s+/);
      return { path, width: parseInt(width, 10) };
    })
    .filter(({ path, width }) => path && width > 0 && width <= WIDEST)
    .sort((a, b) => a.width - b.width);
  const fits = sizes.find(({ width }) => width >= need);
  return (
    (fits ?? sizes.at(-1))?.path ?? (typeof src === "string" ? src : undefined)
  );
}

export interface PlanNeeds {
  /** The plan's slug now, if it was renamed. */
  slug: string;
  name: string;
  /** How many recipes are in it, its sub-plans' included. */
  recipes: number;
  photos: string[];
}

/** What taking `slug` needs, or undefined when the library has no such plan. */
export function planNeeds(
  library: Library,
  slug: string,
  need?: number,
): PlanNeeds | undefined {
  const plan = findGroup(library, slug);
  if (!plan) return undefined;
  const photos = new Set<string>();
  const picture = (of: "recipe" | "plan", at: string, image?: string) => {
    const path = image && photoPath(of, at, image, need);
    if (path) photos.add(path);
  };

  const plans = new Set<string>();
  const inPlan = new Set<string>();
  const visit = (asked: string) => {
    const found = findGroup(library, asked);
    if (!found || plans.has(found.slug)) return;
    plans.add(found.slug);
    picture("plan", found.slug, found.group.image);
    for (const item of found.group.items ?? []) {
      if (item.group !== undefined) {
        visit(item.group);
      } else {
        const recipe = findRecipe(library, item.recipe);
        if (recipe) inPlan.add(recipe.slug);
      }
    }
  };
  visit(plan.slug);

  /* A crust linked from the pie: opened from it, so its photo comes too. A
   * Set is walked as it grows, so a link's own links are followed once. */
  const recipes = new Set(inPlan);
  for (const at of recipes) {
    const recipe = library.recipes[at];
    picture("recipe", at, recipe.image);
    const text = JSON.stringify([
      recipe.description,
      recipe.ingredients,
      recipe.instructions,
      recipe.notes,
    ]);
    for (const linked of linkedRecipeSlugs(text)) {
      const found = findRecipe(library, linked);
      if (found) recipes.add(found.slug);
    }
  }
  return {
    slug: plan.slug,
    name: plan.group.name,
    recipes: inPlan.size,
    photos: [...photos],
  };
}
