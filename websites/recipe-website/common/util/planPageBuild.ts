import type { TermTree } from "@discontent/cms/taxonomies/tree";
import type { Group, GroupItem, Recipe } from "../controller/types";
import { tagSlug } from "../controller/tagSlug";
import {
  holidayAliasTarget,
  holidayChildren,
  holidayRule,
} from "../controller/holidaysPage";
import { walkGroupRecipes } from "./groupShoppingWalk";
import { isDrinkRecipe } from "./drinkCount";
import { readPlanTimes } from "./planTimes";
import { chopViews, prepOnce, readCuts } from "./prepOnce";
import { readPrepSteps } from "./prepSteps";
import { clockTimerKeys, readClockSteps } from "./dinnerSteps";
import { readVariations, recipeOnPath, timesOnPath } from "./readChoices";
import { itemVariationView } from "./itemVariation";
import { gramsTableOf, type GramsBankEntry } from "./gramsBank";
import { nutritionTableOfBank, type NutritionBank } from "./nutritionBank";
import { recipeNutrition } from "./nutrition";
import { hasPlanDays } from "./planDayItems";
import { dishKey, planDaysView, type PlanDishNutrition } from "./planDayView";
import type { Picks } from "./alternatives";
import type {
  PlanHoliday,
  PlanPageData,
  PlanRecipeView,
  PlanRowView,
  PlanSubPlanView,
} from "./planPage";

/*
 * The meal-plan page's data (43p1), worked out from records someone else read:
 * the server's cached item reads (`controller/data/readPlanPage.ts`), or the
 * library on the device when the editor is out of reach (72a). Pure.
 */

type MaybePromise<T> = T | Promise<T>;

/** One row's item with what it names (`resolveGroupItems`). */
export interface PlanItem {
  item: GroupItem;
  recipe: Recipe | null;
  group: Group | null;
}

/** Where the plan's recipes, sub-plans, terms and banks come from. */
export interface PlanReads {
  group: (slug: string) => MaybePromise<Group | null>;
  recipe: (slug: string) => MaybePromise<Recipe | null>;
  tree: () => MaybePromise<TermTree | null>;
  /** Read only for a plan by day (58e1). */
  banks: () => MaybePromise<{
    grams: readonly GramsBankEntry[];
    nutrition: NutritionBank;
  }>;
}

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
  reads: PlanReads,
): Promise<PlanSubPlanView> {
  const walk = await walkGroupRecipes(
    slug,
    async (child) => reads.group(child),
    {
      maxRecipes: SUB_PLAN_RECIPES,
      maxVisits: SUB_PLAN_RECIPES * 4,
    },
  );
  const recipes = await Promise.all(
    walk.recipes.map(async ({ slug: recipeSlug }) => {
      const recipe = await reads.recipe(recipeSlug);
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
export function planHoliday(
  tags: readonly string[] | undefined,
  tree: TermTree | null,
): PlanHoliday | undefined {
  if (!tags || tags.length === 0 || !tree) return undefined;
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
 * 58e1: each recipe's nutrition a serving, for a plan by day, only when a
 * row carries a `day`.
 */
async function planNutrition(
  items: PlanItem[],
  reads: PlanReads,
): Promise<Map<string, PlanDishNutrition>> {
  const { grams: gramsEntries, nutrition: nutritionBank } = await reads.banks();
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

/** The page's data, from the group and its rows (`resolveGroupItems`). */
export async function buildPlanPage(
  group: Group,
  slug: string,
  items: PlanItem[],
  reads: PlanReads,
  /** Lets a date set by hand to a time of day count while it is ahead. */
  now?: number,
): Promise<PlanPageData> {
  const stored = items.map(({ item }) => item);
  const byDay = hasPlanDays(stored);
  const nutrition = byDay ? await planNutrition(items, reads) : undefined;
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
              ? { item, group: await subPlanView(item.group, child, reads) }
              : { item, missing: `Plan not found: ${item.group}` };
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
    group.tags?.length
      ? Promise.resolve(reads.tree()).then(
          (tree) => planHoliday(group.tags, tree),
          () => undefined,
        )
      : undefined,
  ]);
  const chop =
    group.kind === "meal-plan"
      ? chopViews(
          prepOnce(
            {
              date: group.date,
              ...(holiday?.rule ? { rule: holiday.rule } : {}),
            },
            items.map(({ item, recipe }) => ({
              item,
              ...(item.recipe !== undefined && recipe
                ? {
                    recipe: {
                      slug: item.recipe,
                      name: recipe.name,
                      cuts: readCuts(recipe, item.variation),
                    },
                  }
                : {}),
            })),
            now,
          ),
        )
      : [];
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
    ...(chop.length > 0 ? { chop } : {}),
  };
}
