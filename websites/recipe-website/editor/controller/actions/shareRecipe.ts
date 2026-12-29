"use server";

import { recipeItems } from "recipe-website-common/controller/data/readRecipeItem";
import { readRecipeMark } from "recipe-website-common/controller/data/readRecipeMark";
import type { PublicSite } from "recipe-website-common/components/View/SendRecipe/useLinkState";
import { readSettings } from "@/settings";
import { authenticateUser } from "./shared";

/**
 * What the recipe's own page tells its Share, for a recipe that isn't open
 * (the app's menu on a held link).
 */
export async function shareSiteFor(
  slug: unknown,
): Promise<{ site: PublicSite } | { error: string }> {
  if (typeof slug !== "string" || !slug) {
    return { error: "This recipe is gone, so there is nothing to share." };
  }
  if (!(await authenticateUser())) return { error: "Sign in to share this." };
  const [{ siteAddress, editorAddress }, recipe] = await Promise.all([
    readSettings(),
    recipeItems.read(slug),
  ]);
  return {
    site: {
      address: siteAddress,
      editor: editorAddress,
      owner: true,
      ...(recipe ? { mark: await readRecipeMark(slug, recipe) } : {}),
    },
  };
}
