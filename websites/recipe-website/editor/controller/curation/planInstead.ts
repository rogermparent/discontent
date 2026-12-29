/**
 * "Something else" on a planned dish (docs/plan-changes.md): the book read, and
 * what was had lately, for `insteadOf`. Only reads.
 */
import type {
  InsteadOffer,
  PlanInstead,
} from "recipe-website-common/components/GroupDetailPage/types";
import { insteadOf } from "recipe-website-common/util/planInstead";
import type { DishYield } from "recipe-website-common/util/planMove";
import {
  PLAN_CHANGED,
  planItemsKey,
} from "recipe-website-common/util/planPage";
import {
  countedPieces,
  yieldReading,
} from "recipe-website-common/util/servings";
import { newSeed, readBook } from "recipe-website-common/util/suggestPicker";
import type { CurationContext } from "./context";
import { getGroup } from "./groups";
import { readRecentDishes } from "./recentDishes";
import { getRecipe, readAllRecipeRows } from "./recipes";
import { listTerms } from "./terms";

export async function planInstead(
  ctx: CurationContext,
  {
    slug,
    row,
    base,
    leaveOut,
    seed = newSeed(),
    today = new Date().toISOString().slice(0, 10),
  }: {
    slug: string;
    row: number;
    /** `planItemsKey` of the rows the page shows: `row` is an index in them. */
    base: string;
    leaveOut: readonly string[];
    seed?: number;
    today?: string;
  },
): Promise<PlanInstead | { error: string }> {
  const items = (await getGroup(ctx, slug)).group.items ?? [];
  if (planItemsKey(items) !== base) return { error: PLAN_CHANGED };
  const [rows, { terms }, { recent }] = await Promise.all([
    readAllRecipeRows(ctx),
    listTerms(ctx),
    /* Not this plan: its own dishes are left out as they are. */
    readRecentDishes(ctx, { start: today, leaveOut: [slug] }),
  ]);
  const picks = insteadOf(readBook(rows, terms), items, row, {
    seed,
    recent: new Map([...recent].map(([key, { weight }]) => [key, weight])),
    leaveOut: new Set(leaveOut),
  });
  const yieldsOf = async (recipe: string): Promise<DishYield | undefined> => {
    const reading = yieldReading(
      (await getRecipe(ctx, recipe)).recipe.recipeYield,
    );
    return (
      reading && { servings: reading.count, pieces: countedPieces(reading) }
    );
  };
  const old = items[row]?.recipe;
  const [was, ...offered] = await Promise.all([
    old === undefined ? undefined : yieldsOf(old).catch(() => undefined),
    ...picks.map(async (pick): Promise<InsteadOffer> => {
      const yields = await yieldsOf(pick.slug);
      return { ...pick, ...(yields ? { yields } : {}) };
    }),
  ]);
  return {
    picks: offered.map((pick) => ({ ...pick, ...(was ? { was } : {}) })),
  };
}
