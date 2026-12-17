/**
 * The meal-plan page by day (58e1, D8): when a plan's rows carry `day`, the
 * page reads them as days → meals → dishes, each day's nutrition a person
 * (one portion of each dish eaten that day, and of a component a dish
 * uses), and a Cooking list of what to make each day.
 *
 * - A row with a `from` naming a cook of the **same** recipe eats
 *   leftovers: "From Sun's Chili".
 * - A row with a `from` naming another recipe's cook uses it as a
 *   component: "Uses Sun's Chili" — it is cooked, and counts a portion of
 *   the component.
 * - A cook that feeds more than its own meal says how much to make:
 *   "Cook ×8 portions" (its own portions and every `from` row's).
 *
 * A dish under `PLAN_COVERAGE_MIN` counted by weight is left out of a
 * day's totals and named (the coverage caveat, D3).
 *
 * Pure, and safe in the browser.
 */
import type { GroupItem } from "../controller/types";
import { isLeftoverRow } from "./planDayItems";
import { PLAN_COVERAGE_MIN, dayDate, type PlanNutrients } from "./planDays";

/** A recipe's nutrition for the page: per serving, and how much was counted. */
export interface PlanDishNutrition {
  per: PlanNutrients;
  /** Coverage by weight, 0–1. */
  coverage: number;
}

export interface PlanDayMeal {
  meal: string;
  /** Indices into the plan's rows. */
  rows: number[];
}

export interface PlanDayView {
  day: number;
  /** YYYY-MM-DD. */
  date: string;
  /** "Sun". */
  weekday: string;
  /** "Sun, Dec 6". */
  label: string;
  meals: PlanDayMeal[];
  /** A person's totals (rounded as a label), or none when nothing counts. */
  totals?: PlanNutrients;
  /** Dishes the totals leave out (under the coverage bar, or unread). */
  uncounted: string[];
}

export interface PlanCookingDay {
  day: number;
  label: string;
  cooks: {
    row: number;
    slug: string;
    name: string;
    /** Portions it makes: its own and every row's that eats from it. */
    portions: number;
    scale?: string;
  }[];
}

export interface PlanDaysView {
  days: PlanDayView[];
  cooking: PlanCookingDay[];
  /** Each row's line ("Cook ×8 portions", "From Sun's Chili"), by index. */
  lines: Record<number, string>;
}

const MEAL_ORDER = ["breakfast", "brunch", "lunch", "dinner", "snack"];

function mealRank(meal: string): number {
  const index = MEAL_ORDER.indexOf(meal.toLowerCase());
  return index < 0 ? MEAL_ORDER.length : index;
}

/** YYYY-MM-DD of the group's date (UTC, as `dayDate` counts). */
export function planStart(date: number): string {
  return new Date(Number.isFinite(date) ? date : 0).toISOString().slice(0, 10);
}

function dayLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function round(totals: PlanNutrients): PlanNutrients {
  const out: PlanNutrients = {};
  for (const [key, value] of Object.entries(totals) as [
    keyof PlanNutrients,
    number,
  ][]) {
    out[key] =
      key === "kcal"
        ? Math.round(value / 10) * 10
        : key === "iron"
          ? Math.round(value * 10) / 10
          : Math.round(value);
  }
  return out;
}

/**
 * The plan by day, or `undefined` when no row carries a `day` (a plan of
 * labels reads as before). `names`: each recipe row's name by slug;
 * `nutrition`: each recipe's per serving and coverage, where read.
 */
export function planDaysView(
  items: readonly GroupItem[],
  {
    date,
    names,
    nutrition,
  }: {
    date: number;
    names: ReadonlyMap<string, string>;
    nutrition?: ReadonlyMap<string, PlanDishNutrition>;
  },
): PlanDaysView | undefined {
  if (!items.some((item) => typeof item.day === "number")) return undefined;
  const start = planStart(date);
  const nameOf = (slug: string) => names.get(slug) ?? slug;
  const cookRow = new Map<string, number>();
  items.forEach((item, index) => {
    if (item.cook !== undefined) cookRow.set(item.cook, index);
  });
  const weekdayOf = (index: number) => {
    const day = items[index].day;
    return typeof day === "number" ? dayDate(start, day).weekday : undefined;
  };

  /* The cook row a row eats: its cook when it is leftovers, else itself. */
  const sourceRow = (index: number): number => {
    const item = items[index];
    if (!isLeftoverRow(item, items)) return index;
    return cookRow.get(item.from!) ?? index;
  };
  /* The component a row's dish uses — leftovers of the chili mac carry
   * the chili too (De2): its cook row's `from` naming another recipe. */
  const componentRow = (index: number): number | undefined => {
    const source = items[sourceRow(index)];
    if (source.from === undefined) return undefined;
    const at = cookRow.get(source.from);
    return at !== undefined && items[at].recipe !== source.recipe
      ? at
      : undefined;
  };

  /* What each cook makes: its own portions and every row's that eats from it. */
  const makes = new Map<number, number>();
  items.forEach((item, index) => {
    if (item.recipe === undefined) return;
    const portions = item.portions ?? 0;
    const source = sourceRow(index);
    makes.set(source, (makes.get(source) ?? 0) + portions);
    const component = componentRow(index);
    if (component !== undefined) {
      makes.set(component, (makes.get(component) ?? 0) + portions);
    }
  });

  const lines: Record<number, string> = {};
  items.forEach((item, index) => {
    if (item.recipe === undefined) return;
    const parts: string[] = [];
    const at = item.from !== undefined ? cookRow.get(item.from) : undefined;
    if (at !== undefined) {
      const cook = items[at];
      const whose = `${weekdayOf(at) ?? "the"}'s ${nameOf(cook.recipe ?? "")}`;
      parts.push(
        isLeftoverRow(item, items) ? `From ${whose}` : `Uses ${whose}`,
      );
    }
    const made = makes.get(index);
    if (
      made !== undefined &&
      made > 0 &&
      !isLeftoverRow(item, items) &&
      made > (item.portions ?? 0)
    ) {
      parts.push(`Cook ×${made} portions`);
    }
    if (parts.length > 0) lines[index] = parts.join(" · ");
  });

  /* The days, in order; each its meals in a day's order. */
  const dayNumbers = [
    ...new Set(
      items.flatMap((item) => (typeof item.day === "number" ? [item.day] : [])),
    ),
  ].sort((a, b) => a - b);
  const days: PlanDayView[] = dayNumbers.map((day) => {
    const { date: when, weekday } = dayDate(start, day);
    const byMeal = new Map<string, number[]>();
    items.forEach((item, index) => {
      if (item.day !== day) return;
      const meal = item.meal ?? "meal";
      byMeal.set(meal, [...(byMeal.get(meal) ?? []), index]);
    });
    const meals = [...byMeal.entries()]
      .sort((a, b) => mealRank(a[0]) - mealRank(b[0]))
      .map(([meal, rows]) => ({ meal, rows }));
    const totals: PlanNutrients = {};
    const uncounted: string[] = [];
    let counted = 0;
    const count = (row: GroupItem) => {
      const slug = row.recipe!;
      const facts = nutrition?.get(dishKey(row));
      if (!facts || facts.coverage < PLAN_COVERAGE_MIN) {
        uncounted.push(nameOf(slug));
        return;
      }
      counted++;
      for (const [key, value] of Object.entries(facts.per) as [
        keyof PlanNutrients,
        number,
      ][]) {
        totals[key] = (totals[key] ?? 0) + value;
      }
    };
    for (const { rows } of meals) {
      for (const index of rows) {
        const item = items[index];
        if (item.recipe === undefined) continue;
        count(item);
        const component = componentRow(index);
        if (component !== undefined && items[component].recipe !== undefined) {
          count(items[component]);
        }
      }
    }
    return {
      day,
      date: when,
      weekday,
      label: dayLabel(when),
      meals,
      ...(nutrition && counted > 0 ? { totals: round(totals) } : {}),
      uncounted: [...new Set(uncounted)],
    };
  });

  /* The Cooking list: each cook on its day. */
  const cooking: PlanCookingDay[] = days
    .map((view) => ({
      day: view.day,
      label: view.label,
      cooks: view.meals.flatMap(({ rows }) =>
        rows.flatMap((index) => {
          const item = items[index];
          if (item.recipe === undefined || isLeftoverRow(item, items)) {
            return [];
          }
          return [
            {
              row: index,
              slug: item.recipe,
              name: nameOf(item.recipe),
              portions: makes.get(index) ?? item.portions ?? 0,
              ...(item.scale ? { scale: item.scale } : {}),
            },
          ];
        }),
      ),
    }))
    .filter((day) => day.cooks.length > 0);
  return { days, cooking, lines };
}

/**
 * The key a dish's nutrition is read by (65k): its recipe, and the picks a
 * row with a variation cooks — the bagels batch and the pretzels batch
 * are two dishes.
 */
export function dishKey(item: Pick<GroupItem, "recipe" | "variation">): string {
  const picks = Object.entries(item.variation?.picks ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, slug]) => `${key}:${slug}`)
    .join(",");
  return picks ? `${item.recipe}~${picks}` : (item.recipe ?? "");
}
