"use server";

import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { RecipeView } from "recipe-website-common/components/View";
import type { Recipe } from "recipe-website-common/controller/types";
import { SpikeServerView } from "./SpikeServerView";

/**
 * 70a item (e): the server side of a view, two ways.
 *
 * - `loadSpikeView` (e3): a data loader. A view asks for its route's data
 *   and renders it with a client component that takes the route from the
 *   view's context.
 * - `renderSpikeView` (e2, by a public API): a React Server Function that
 *   returns the route's server-rendered element, client components
 *   included, for the view to render as it is.
 *
 * A server function is reachable by its id from any page whose bundle
 * names it, so each refuses outside TEST_MODE, as the route does.
 * (`renderRecipeView`, below, is the third.)
 */

export type SpikeViewData = {
  route: string;
  title: string;
  links: { route: string; label: string }[];
  renderedAt: number;
};

const NAMES = ["a", "b", "c", "d"];

function parse(route: string): string | null {
  const match = /^\/test-shell\/([a-d])$/.exec(route);
  return match ? match[1] : null;
}

export async function loadSpikeView(route: string): Promise<SpikeViewData> {
  if (!process.env.TEST_MODE) throw new Error("Not available");
  const name = parse(route);
  if (!name) throw new Error(`No view for ${route}`);
  return {
    route,
    title: `View page ${name}`,
    links: NAMES.filter((n) => n !== name).map((n) => ({
      route: `/test-shell/${n}`,
      label: `Page ${n}`,
    })),
    renderedAt: Date.now(),
  };
}

export async function renderSpikeView(route: string) {
  if (!process.env.TEST_MODE) throw new Error("Not available");
  const name = parse(route);
  if (!name) throw new Error(`No view for ${route}`);
  return <SpikeServerView name={name} />;
}

/**
 * 70a item (e) on a real page: the recipe page's own `RecipeView` (an
 * async server component: image transforms, grams and nutrition worked
 * out on the server) rendered for a view that opens after the first load.
 * With `draft`, it renders that object instead of the saved recipe: the
 * draft has to travel to the server and back.
 */
export async function renderRecipeView(slug: string, draft?: Recipe) {
  if (!process.env.TEST_MODE) throw new Error("Not available");
  const recipe = draft ?? (await recipeItems.read(slug));
  if (!recipe) throw new Error(`No recipe ${slug}`);
  return <RecipeView recipe={recipe} slug={slug} />;
}
