import type { Group } from "../types";
import {
  buildPlanPage,
  planHoliday,
  type PlanReads,
} from "../../util/planPageBuild";
import type { PlanHoliday, PlanPageData } from "../../util/planPage";
import type { ResolvedGroupItem } from "./resolveGroupItems";
import { groupItems } from "./readGroupItem";
import { recipeItems } from "./readRecipeItem";
import { tagTermReads } from "./readTagTerms";
import { gramsBankOrSeed, readGramsBankEntries } from "./readGramsBank";
import {
  nutritionBankOrSeed,
  readNutritionBankData,
} from "./readNutritionBank";

/**
 * The meal-plan page's reads (43p1), in both apps: the rows the route
 * already resolved (`resolveGroupItems`, one level, the plan's order), each
 * recipe's clock read from its steps (`readPlanTimes`, D5), each sub-plan's
 * own recipes walked for the row that opens in place, and the holiday the
 * plan is for, from its tags.
 *
 * Everything here goes through the cached item reads and the cached term
 * tree, so a retitled recipe or a renamed holiday shows on the next render
 * with no new invalidation (the same tags the group page already carried).
 * The result is plain data, small enough to hand to the client page: the
 * full recipes stay on the server, and so do the banks (58e1), read only for
 * a plan by day. The working out is `buildPlanPage`.
 */

/** The holiday a plan is for: its first tag that is a holiday, or one's alias. */
export async function readPlanHoliday(
  tags: readonly string[] | undefined,
): Promise<PlanHoliday | undefined> {
  if (!tags || tags.length === 0) return undefined;
  return planHoliday(tags, await tagTermReads.tree.read().catch(() => null));
}

/** The page's data, from the group and the rows `resolveGroupItems` read. */
export function readPlanPage(
  group: Group,
  slug: string,
  items: ResolvedGroupItem[],
): Promise<PlanPageData> {
  const reads: PlanReads = {
    group: (child) => groupItems.read(child),
    recipe: (recipe) => recipeItems.read(recipe),
    tree: () => tagTermReads.tree.read(),
    banks: async () => {
      /* A bank that can't be read is the seed alone, said in the log. */
      const [grams, nutrition] = await Promise.all([
        readGramsBankEntries().catch(gramsBankOrSeed),
        readNutritionBankData().catch(nutritionBankOrSeed),
      ]);
      return { grams, nutrition };
    },
  };
  return buildPlanPage(group, slug, items, reads, Date.now());
}
