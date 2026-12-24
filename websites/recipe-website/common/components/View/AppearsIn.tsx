import { groupsByRecipeReads } from "../../controller/data/readGroupsByRecipe";
import { AppearsInList } from "./AppearsInList";

/**
 * The groups this recipe is in — one O(1) aggregate read, no walk of anything.
 *
 * The direction is what makes this cheap. Asking "which groups list me?" from
 * the recipe would mean scanning every group on every recipe render; the
 * `groupsByRecipe` fold answers it once per group write instead, and a *recipe*
 * write leaves the value identical, so the aggregate layer reports
 * `changed: false` and fires no tag (D4).
 *
 * Direct parents only, and since 23c that is a decision rather than a fact
 * about the data: a recipe inside a meal plan inside a collection lists the
 * meal plan, because that is the row a reader can click and have explained
 * (D16). Both apps get this because `RecipeView` is shared.
 */
export async function AppearsIn({ slug }: { slug: string }) {
  const map = (await groupsByRecipeReads.read()) ?? {};
  return <AppearsInList groups={map[slug]} />;
}

export default AppearsIn;
