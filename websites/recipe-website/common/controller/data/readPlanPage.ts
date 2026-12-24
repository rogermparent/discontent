import type { Group, Recipe } from "../types";
import type { ResolvedGroupItem } from "./resolveGroupItems";
import { groupItems } from "./readGroupItem";
import { recipeItems } from "./readRecipeItem";
import { tagTermReads } from "./readTagTerms";
import { tagSlug } from "../tagSlug";
import {
  holidayAliasTarget,
  holidayChildren,
  holidayRule,
} from "../holidaysPage";
import { walkGroupRecipes } from "../../util/groupShoppingWalk";
import { isDrinkRecipe } from "../../util/drinkCount";
import { readPlanTimes } from "../../util/planTimes";
import { readPrepSteps } from "../../util/prepSteps";
import { clockTimerKeys, readClockSteps } from "../../util/dinnerSteps";
import {
  readVariations,
  recipeOnPath,
  timesOnPath,
} from "../../util/readChoices";
import { itemVariationView } from "../../util/itemVariation";
import { gramsTableOf } from "../../util/gramsBank";
import { nutritionTableOfBank } from "../../util/nutritionBank";
import { recipeNutrition } from "../../util/nutrition";
import { hasPlanDays } from "../../util/planDayItems";
import {
  dishKey,
  planDaysView,
  type PlanDishNutrition,
} from "../../util/planDayView";
import type { Picks } from "../../util/alternatives";
import { gramsBankOrSeed, readGramsBankEntries } from "./readGramsBank";
import {
  nutritionBankOrSeed,
  readNutritionBankData,
} from "./readNutritionBank";
import type {
  PlanHoliday,
  PlanPageData,
  PlanRecipeView,
  PlanRowView,
  PlanSubPlanView,
} from "../../util/planPage";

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
 * full recipes stay on the server.
 */

/** How much of a sub-plan the row lists in place. */
const SUB_PLAN_RECIPES = 48;
/** The sub-plan row's mosaic. */
const SUB_PLAN_THUMBS = 4;

function ingredientCount(recipe: Recipe): number {
  return (recipe.ingredients ?? []).filter(
    (ingredient) => ingredient.type !== "heading",
  ).length;
}

/**
 * One recipe as a plan row shows it. A recipe with alternatives is read on
 * its default path (45e, G2): the default option's steps, lines and yield.
 */
export function planRecipeView(
  slug: string,
  stored: Recipe,
  /** 65k: a row's picks — its option's times, yield and lines. */
  picks?: Picks,
  /** With its steps for "Eat at": more to send, so only where it is shown. */
  clock = false,
): PlanRecipeView {
  const recipe = recipeOnPath(stored, picks);
  /* The total the recipe page shows (46f, Df1): prep + cook when the
     recipe states no total, the row's option's times field by field. */
  const { totalTime } = timesOnPath(stored, picks);
  const prep = readPrepSteps(recipe);
  return {
    slug,
    name: recipe.name,
    date: recipe.date,
    ...(recipe.image ? { image: recipe.image } : {}),
    ...(totalTime ? { totalTime } : {}),
    ...(recipe.recipeYield?.trim()
      ? { yieldText: recipe.recipeYield.trim() }
      : {}),
    ingredientCount: ingredientCount(recipe),
    drink: isDrinkRecipe(recipe),
    times: readPlanTimes(recipe),
    ...(prep.length > 0 ? { prep } : {}),
    ...(clock
      ? { clock: readClockSteps(recipe, clockTimerKeys(stored, picks)) }
      : {}),
  };
}

async function subPlanView(
  slug: string,
  group: Group,
): Promise<PlanSubPlanView> {
  const walk = await walkGroupRecipes(slug, (child) => groupItems.read(child), {
    maxRecipes: SUB_PLAN_RECIPES,
    maxVisits: SUB_PLAN_RECIPES * 4,
  });
  const recipes = await Promise.all(
    walk.recipes.map(async ({ slug: recipeSlug }) => {
      const recipe = await recipeItems.read(recipeSlug);
      return {
        slug: recipeSlug,
        name: recipe?.name ?? recipeSlug,
        ...(recipe?.image ? { image: recipe.image } : {}),
        found: Boolean(recipe),
      };
    }),
  );
  return {
    slug,
    name: group.name,
    ...(group.image ? { image: group.image } : {}),
    recipes: recipes.map(({ slug: s, name, found }) => ({
      slug: s,
      name,
      found,
    })),
    thumbs: recipes
      .filter((recipe) => recipe.image)
      .slice(0, SUB_PLAN_THUMBS)
      .map(({ slug: s, image }) => ({ slug: s, image: image! })),
    ...(walk.truncated ? { truncated: true } : {}),
    /* It cooks anything: every plan has a run sheet since 46h (`hasRunSheet`). */
    ...(recipes.length > 0 ? { sheet: true as const } : {}),
  };
}

/** The holiday a plan is for: its first tag that is a holiday, or one's alias. */
export async function readPlanHoliday(
  tags: readonly string[] | undefined,
): Promise<PlanHoliday | undefined> {
  if (!tags || tags.length === 0) return undefined;
  const tree = await tagTermReads.tree.read().catch(() => null);
  if (!tree) return undefined;
  const holidays = holidayChildren(tree);
  for (const tag of tags) {
    const slug = tagSlug(tag);
    const target = holidays.includes(slug)
      ? { slug, label: tree[slug]?.label ?? tag }
      : holidayAliasTarget(tree, slug);
    if (!target) continue;
    const rule = holidayRule(tree, target.slug);
    return {
      slug: target.slug,
      label: target.label,
      ...(rule ? { rule } : {}),
    };
  }
  return undefined;
}

/**
 * 58e1: each recipe's nutrition a serving, for a plan by day — read on the
 * server (the banks never ship to the browser), only when a row carries a
 * `day`. A bank that can't be read is the seed alone, said in the log.
 */
async function planNutrition(
  items: ResolvedGroupItem[],
): Promise<Map<string, PlanDishNutrition>> {
  const [gramsEntries, nutritionBank] = await Promise.all([
    readGramsBankEntries().catch(gramsBankOrSeed),
    readNutritionBankData().catch(nutritionBankOrSeed),
  ]);
  const tables = {
    grams: gramsTableOf(gramsEntries),
    nutrition: nutritionTableOfBank(nutritionBank),
  };
  const out = new Map<string, PlanDishNutrition>();
  for (const { item, recipe } of items) {
    const key = dishKey(item);
    if (item.recipe === undefined || !recipe || out.has(key)) continue;
    /* 65k: on the row's own pick, set or side. */
    const label = recipeNutrition(recipe, tables, item.variation?.picks);
    out.set(key, {
      per: { ...label.exact.perServing },
      coverage: label.coverage.counted > 0 ? label.coverage.byWeight : 0,
    });
  }
  return out;
}

/** The page's data, from the group and the rows `resolveGroupItems` read. */
export async function readPlanPage(
  group: Group,
  slug: string,
  items: ResolvedGroupItem[],
): Promise<PlanPageData> {
  const stored = items.map(({ item }) => item);
  const byDay = hasPlanDays(stored);
  const nutrition = byDay ? await planNutrition(items) : undefined;
  const names = new Map<string, string>();
  for (const { item, recipe } of items) {
    if (item.recipe !== undefined && recipe)
      names.set(item.recipe, recipe.name);
  }
  const days = byDay
    ? planDaysView(stored, { date: group.date, names, nutrition })
    : undefined;
  const [rows, holiday] = await Promise.all([
    Promise.all(
      items.map(
        async ({ item, recipe, group: child }): Promise<PlanRowView> => {
          if (item.group !== undefined) {
            return child
              ? { item, group: await subPlanView(item.group, child) }
              : { item, missing: `Group not found: ${item.group}` };
          }
          if (!recipe) {
            return { item, missing: `Recipe not found: ${item.recipe}` };
          }
          /* 65k: the row's variation, read against the recipe now. */
          const variation = item.variation
            ? itemVariationView(readVariations(recipe), item)
            : undefined;
          return {
            item,
            recipe: planRecipeView(
              item.recipe,
              recipe,
              item.variation?.picks,
              group.kind === "meal-plan",
            ),
            ...(variation ? { variation } : {}),
          };
        },
      ),
    ),
    readPlanHoliday(group.tags),
  ]);
  return {
    slug,
    name: group.name,
    kind: group.kind,
    date: group.date,
    ...(group.tags?.length ? { tags: group.tags } : {}),
    ...(holiday ? { holiday } : {}),
    rows: days
      ? rows.map((row, index) =>
          days.lines[index] ? { ...row, portion: days.lines[index] } : row,
        )
      : rows,
    ...(days ? { days: { days: days.days, cooking: days.cooking } } : {}),
  };
}
