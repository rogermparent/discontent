/**
 * Which of a plan's rows make one meal, and what each brings to the clock
 * (`dinnerClock.ts`). A plan of one dinner is one meal; a week, or a whole-day
 * plan, is one for each day and meal it names.
 *
 * Pure, and safe in the browser.
 */
import type { ClockDish } from "./dinnerClock";
import type { ClockRecipe } from "./dinnerSteps";
import { rowDays } from "./planCalendar";
import { formatDayShort, parseDayKey } from "./holidays";
import {
  readLabel,
  tickKeys,
  type PlanPageData,
  type PlanRowView,
} from "./planPage";

/** A row of the meal that is on the clock. */
export interface MealDish {
  key: string;
  row: PlanRowView;
  recipe: ClockRecipe;
  dish: ClockDish;
}

export interface Meal {
  /** What its state is kept by; empty for a plan that is one meal. */
  key: string;
  /** "Wed 23 Dec · dinner"; empty for a plan that is one meal. */
  label: string;
  /** The day it is eaten, `YYYY-MM-DD`, where the plan says. */
  day?: string;
  dishes: MealDish[];
  /** Rows nothing can time, and why. */
  untimed: Array<{
    row: PlanRowView;
    why: "weight" | "time" | "steps" | "plan";
    step?: number;
  }>;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A plan's meals, in its order. `rows` are the ones cooked: a leftover row
 * isn't (`isLeftoverRow`), and a missing recipe has no steps.
 */
export function planMeals(
  data: Pick<PlanPageData, "date" | "holiday">,
  rows: readonly PlanRowView[],
  now?: number,
): Meal[] {
  const items = rows.map(({ item }) => item);
  const keys = tickKeys(items);
  const days = rowDays(
    {
      date: data.date,
      ...(data.holiday?.rule ? { rule: data.holiday.rule } : {}),
    },
    items,
    now,
  );
  const meals = new Map<string, Meal>();
  rows.forEach((row, index) => {
    if (row.missing) return;
    const { item, recipe, group } = row;
    const label = readLabel(item.label ?? "");
    const slot = item.meal ?? (label.day ? label.rest : "");
    const when =
      typeof item.day === "number" ? `day ${item.day}` : (label.day ?? "");
    const key = [when, slot].filter(Boolean).join(" ").toLowerCase();
    let meal = meals.get(key);
    if (!meal) {
      const day = days[index];
      meal = {
        key,
        label: [
          day && when ? formatDayShort(parseDayKey(day)) : capital(when),
          when ? slot : capital(slot),
        ]
          .filter(Boolean)
          .join(" · "),
        ...(day ? { day } : {}),
        dishes: [],
        untimed: [],
      };
      meals.set(key, meal);
    }
    if (group) {
      meal.untimed.push({ row, why: "plan" });
      return;
    }
    if (!recipe?.clock) return;
    if (recipe.clock.unsure) {
      const { why, step } = recipe.clock.unsure;
      meal.untimed.push({ row, why, step });
      return;
    }
    if (recipe.clock.steps.length === 0) {
      meal.untimed.push({ row, why: "steps" });
      return;
    }
    meal.dishes.push({
      key: keys[index],
      row,
      recipe: recipe.clock,
      dish: {
        key: keys[index],
        name: recipe.name,
        steps: recipe.clock.steps,
        ...(recipe.clock.preheats ? { preheats: true } : {}),
        ...((item.meal ?? item.label) ? { meal: item.meal ?? item.label } : {}),
      },
    });
  });
  const all = [...meals.values()].filter(({ dishes }) => dishes.length > 0);
  return all.length === 1 ? [{ ...all[0], key: "", label: "" }] : all;
}
