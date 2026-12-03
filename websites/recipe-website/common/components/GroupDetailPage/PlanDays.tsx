"use client";

import Link from "next/link";
import { CalendarDays, CookingPot } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import { amountWords, type PlanNutrient } from "../../util/planAmounts";
import type { PlanPageData, PlanRowView } from "../../util/planPage";
import { panelClass } from "./PlanRail";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const headingClass =
  "flex items-center gap-2 font-display text-lg font-semibold tracking-[-0.02em]";

/** The nutrients a day's line shows, in order. */
const DAY_NUTRIENTS: PlanNutrient[] = [
  "kcal",
  "protein",
  "carbs",
  "fat",
  "fiber",
  "sodium",
];

const mealName = (meal: string) => meal.charAt(0).toUpperCase() + meal.slice(1);

/**
 * A whole-day plan (58e1, D8): each day → its meals → their dishes, with
 * "From Sun's Chili" for leftovers and "Cook ×8 portions" for a cook that
 * feeds later meals; each day's nutrition a person (one portion of each
 * dish), with the coverage caveat; and the Cooking list — what to make
 * each day. Shown in Plan mode above the plan's rows, which stay the
 * place to reorder, scale and remove.
 */
export function PlanDays({
  data,
}: {
  data: PlanPageData & { days: NonNullable<PlanPageData["days"]> };
}) {
  const rows = data.rows;
  const dish = (row: PlanRowView | undefined) =>
    row?.recipe ? (
      <Link
        href={`/recipe/${row.recipe.slug}`}
        className={cn(
          /* 24 px tall at least: stacked dishes are touch targets (WCAG
           * 2.2's target size, axe's `target-size`). */
          "inline-flex min-h-6 items-center font-semibold underline-offset-2 hover:underline",
          FOCUS,
        )}
      >
        {row.recipe.name}
      </Link>
    ) : (
      <span className="text-muted-foreground">
        {row?.missing ?? row?.group?.name ?? "—"}
      </span>
    );
  return (
    <div className="flex flex-col gap-4" data-testid="plan-days">
      <section className={panelClass} aria-labelledby="plan-days-heading">
        <h2 id="plan-days-heading" className={headingClass}>
          <CalendarDays aria-hidden className="size-5" />
          By day
        </h2>
        <p className="text-sm text-muted-foreground">
          Each day&apos;s nutrition is for one person: a portion of each dish
          eaten that day. ≈ from the recipes&apos; ingredients, counted by
          weight.
        </p>
        <ol className="flex flex-col divide-y divide-border">
          {data.days.days.map((day) => (
            <li
              key={day.day}
              className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0"
              data-testid="plan-day"
            >
              <h3 className="font-display text-base font-semibold">
                {day.label}
              </h3>
              <dl className="grid grid-cols-[minmax(5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                {day.meals.map((meal) => (
                  <div key={meal.meal} className="contents">
                    <dt className="font-mono text-xs leading-5 uppercase tracking-wider text-muted-foreground">
                      {mealName(meal.meal)}
                    </dt>
                    <dd className="flex min-w-0 flex-col gap-0.5">
                      {meal.rows.map((index) => (
                        <span key={index} className="min-w-0">
                          {dish(rows[index])}
                          {rows[index]?.portion && (
                            <span className="text-muted-foreground">
                              {" "}
                              · {rows[index].portion}
                            </span>
                          )}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
              {day.totals ? (
                <p
                  className="font-mono text-xs text-muted-foreground tabular-nums"
                  data-testid="plan-day-totals"
                >
                  ≈{" "}
                  {DAY_NUTRIENTS.filter(
                    (nutrient) => day.totals?.[nutrient] !== undefined,
                  )
                    .map((nutrient) =>
                      amountWords(nutrient, day.totals?.[nutrient] ?? 0),
                    )
                    .join(" · ")}{" "}
                  a person
                  {day.uncounted.length > 0
                    ? `; not counted: ${day.uncounted.join(", ")}`
                    : ""}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No nutrition counted for this day.
                </p>
              )}
            </li>
          ))}
        </ol>
      </section>
      {data.days.cooking.length > 0 && (
        <section className={panelClass} aria-labelledby="plan-cooking-heading">
          <h2 id="plan-cooking-heading" className={headingClass}>
            <CookingPot aria-hidden className="size-5" />
            Cooking
          </h2>
          <ol className="flex flex-col gap-2" data-testid="plan-cooking">
            {data.days.cooking.map((day) => (
              <li key={day.day} className="flex flex-col gap-0.5 text-sm">
                <span className="font-semibold">{day.label}</span>
                <ul className="flex flex-col gap-0.5">
                  {day.cooks.map((cook) => (
                    <li key={cook.row}>
                      {dish(rows[cook.row])}
                      <span className="text-muted-foreground">
                        {" "}
                        · {cook.portions}{" "}
                        {cook.portions === 1 ? "portion" : "portions"}
                        {cook.scale ? ` (×${cook.scale})` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
