"use client";

import Link from "next/link";
import { Check, X } from "lucide-react";
import { useId } from "react";
import { cn } from "@discontent/component-library/lib/utils";
import type { PlanDaysOutcome } from "recipe-editor/controller/agent/intents/planDays";
import {
  amountWords,
  type PlanNutrient,
} from "recipe-website-common/util/planAmounts";
import { kindReportLine } from "recipe-website-common/util/planKinds";
import { usualReportLine } from "recipe-website-common/util/usualWeek";
import {
  unusedWords,
  type PlanUseUp,
} from "recipe-website-common/util/planUseUp";

/** Each nutrient's row header in the totals. */
const NUTRIENT_LABELS: Readonly<Record<PlanNutrient, string>> = {
  kcal: "Calories",
  fat: "Fat",
  satFat: "Saturated fat",
  cholesterol: "Cholesterol",
  sodium: "Sodium",
  carbs: "Carbohydrate",
  fiber: "Fiber",
  sugars: "Total sugars",
  addedSugars: "Added sugars",
  protein: "Protein",
  potassium: "Potassium",
  calcium: "Calcium",
  iron: "Iron",
};

const SLOT_ORDER = ["breakfast", "brunch", "lunch", "dinner", "snack"];

const cap = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** "1,930 kcal", "125 g": the amount and its unit, the row says what. */
const shortAmount = (nutrient: PlanNutrient, value: number) =>
  amountWords(nutrient, value).split(" ").slice(0, 2).join(" ");

/** The plan's meals, each once, in a day's order (a custom one where it fell). */
export function planSlots(days: PlanDaysOutcome): string[] {
  const seen: string[] = [];
  for (const day of days.days) {
    for (const meal of day.meals) {
      if (!seen.includes(meal.meal)) seen.push(meal.meal);
    }
    /* A meal eaten out is a row too, on a plan with no other. */
    for (const meal of day.out ?? []) if (!seen.includes(meal)) seen.push(meal);
  }
  const rank = (slot: string) => {
    const at = SLOT_ORDER.indexOf(slot.toLowerCase());
    return at >= 0 ? at : SLOT_ORDER.length;
  };
  return seen
    .map((slot, index) => ({ slot, index }))
    .sort((a, b) => rank(a.slot) - rank(b.slot) || a.index - b.index)
    .map(({ slot }) => slot);
}

/** The totals' rows: calories and protein, then every daily target's nutrient. */
export function totalsRows(days: PlanDaysOutcome): PlanNutrient[] {
  const rows: PlanNutrient[] = ["kcal", "protein"];
  for (const target of days.targets) {
    if (target.per === "day" && !rows.includes(target.nutrient)) {
      rows.push(target.nutrient);
    }
  }
  return rows;
}

/**
 * 58e2: a whole-day plan as a day grid — days across, meals down, a real
 * table (row and column headers, the day totals in its `<tfoot>`). Each
 * cell: the dish (linked), "×N portions" on a cook, "from Sun's Chili" on
 * leftovers, "uses Sun's Chili" on a component's user. Each day's totals
 * a person, every targeted nutrient marked meets or misses by shape and
 * words, never colour alone. Then what to cook each day, (63f) each
 * kind-of-dish wish counted ("fish twice: 2 of 2 dinners"), the shortfalls,
 * (59c) the nice-to-have wishes not met, and what was assumed.
 *
 * On a narrow screen the table scrolls sideways inside its own region,
 * the meal names held at its left edge (58e2's De2-1): one table for every
 * reader, its headers intact.
 */
export function PlanDaysCard({ days }: { days: PlanDaysOutcome }) {
  const prefix = useId();
  const captionId = `${prefix}-caption`;
  const slots = planSlots(days);
  const cooks = new Map(days.cooks.map((cook) => [cook.id, cook]));
  const weekdayOf = (day: number) =>
    days.days.find((each) => each.day === day)?.weekday ?? `day ${day}`;
  const rows = totalsRows(days);
  const dayTargets = days.targets.filter((target) => target.per === "day");
  const people = `${days.people} ${days.people === 1 ? "person" : "people"}`;
  return (
    <div
      className="flex min-w-0 flex-col gap-4"
      data-testid="curator-plan-grid"
    >
      {days.changes && (
        <section
          aria-labelledby={`${prefix}-changes`}
          data-testid="curator-plan-changes"
          className="flex flex-col gap-1 rounded-md border-l-2 border-primary bg-background px-3 py-2"
        >
          <h4 id={`${prefix}-changes`} className="text-sm font-semibold">
            What changed
          </h4>
          {days.changes.length > 0 ? (
            <ul className="flex flex-col gap-0.5 text-sm">
              {days.changes.map((change) => (
                <li key={change} data-testid="curator-plan-change">
                  {change}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Nothing: every meal is as it was.
            </p>
          )}
        </section>
      )}
      <div
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
        className="max-w-full overflow-x-auto rounded-md border border-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <table className="min-w-max border-collapse text-sm">
          <caption
            id={captionId}
            className="px-3 py-2 text-left text-xs text-muted-foreground"
          >
            The meals by day, and each day&apos;s totals for one of the {people}
          </caption>
          <thead>
            <tr className="border-b border-border">
              <th
                scope="col"
                className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
              >
                Meal
              </th>
              {days.days.map((day) => (
                <th
                  key={day.day}
                  scope="col"
                  data-testid="curator-plan-grid-day"
                  className="min-w-36 px-3 py-2 text-left align-bottom"
                >
                  <span className="block font-semibold">{day.weekday}</span>
                  <span className="block font-mono text-xs font-normal text-muted-foreground">
                    {day.date.slice(5).replace("-", "/")}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((slot) => (
              <tr key={slot} className="border-b border-border align-top">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground"
                >
                  {cap(slot)}
                </th>
                {days.days.map((day) => {
                  const meal = day.meals.find((each) => each.meal === slot);
                  return (
                    <td
                      key={day.day}
                      data-testid="curator-plan-cell"
                      data-day={day.day}
                      data-meal={slot}
                      className="max-w-48 px-3 py-2"
                    >
                      {day.out?.includes(slot) ? (
                        <span
                          data-testid="curator-plan-out"
                          className="text-muted-foreground"
                        >
                          Eating out
                        </span>
                      ) : !meal || meal.dishes.length === 0 ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="text-muted-foreground"
                          >
                            —
                          </span>
                          <span className="sr-only">nothing planned</span>
                        </>
                      ) : (
                        <ul className="flex flex-col gap-1.5">
                          {meal.dishes.map((dish) => {
                            const from = dish.from
                              ? cooks.get(dish.from)
                              : undefined;
                            const cook = dish.cook
                              ? cooks.get(dish.cook)
                              : undefined;
                            const notes: string[] = [];
                            if (from && from.slug === dish.slug && !dish.cook) {
                              notes.push(
                                `from ${weekdayOf(from.day)}'s ${from.name}`,
                              );
                            } else if (from) {
                              notes.push(
                                `uses ${weekdayOf(from.day)}'s ${from.name}`,
                              );
                            }
                            if (cook) {
                              notes.push(
                                `×${cook.portions} portion${cook.portions === 1 ? "" : "s"}`,
                              );
                            }
                            if (dish.part === "side") notes.push("side");
                            if (dish.uncounted) notes.push("not counted");
                            return (
                              <li
                                key={`${dish.slug}:${dish.part ?? ""}`}
                                data-testid="curator-plan-dish"
                                className="flex flex-col"
                              >
                                <Link
                                  href={`/recipe/${dish.slug}`}
                                  className="inline-flex min-h-6 items-center font-semibold [overflow-wrap:anywhere] underline-offset-2 hover:underline"
                                >
                                  {dish.name}
                                </Link>
                                {notes.length > 0 && (
                                  <span
                                    data-testid="curator-plan-dish-note"
                                    className="text-xs text-muted-foreground"
                                  >
                                    {notes.join(" · ")}
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-background">
            {rows.map((nutrient) => {
              const targets = dayTargets.filter(
                (target) => target.nutrient === nutrient,
              );
              return (
                <tr
                  key={nutrient}
                  data-testid="curator-plan-total"
                  data-nutrient={nutrient}
                  className="border-t border-border"
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-background px-3 py-1.5 text-left text-xs font-semibold"
                  >
                    {NUTRIENT_LABELS[nutrient]}
                  </th>
                  {days.days.map((day) => (
                    <td key={day.day} className="px-3 py-1.5 tabular-nums">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        {day.out &&
                        day.meals.every((meal) => meal.dishes.length === 0)
                          ? "—"
                          : shortAmount(nutrient, day.totals[nutrient] ?? 0)}
                        {targets.map((target) => {
                          /* A day with a meal out: not all of it is here. */
                          if (day.meets[target.id] === undefined) return null;
                          const met = day.meets[target.id] === true;
                          /* 59c: a nice one's miss is said as such, muted. */
                          const nice = target.kind === "nice";
                          const words = `${met ? "meets" : "misses"} “${target.text}”${nice ? " (nice to have)" : ""}`;
                          return (
                            <span
                              key={target.id}
                              data-testid="curator-plan-meets"
                              data-met={String(met)}
                              title={words}
                              className={cn(
                                "inline-flex items-center",
                                met
                                  ? "text-success"
                                  : nice
                                    ? "text-muted-foreground"
                                    : "text-destructive",
                              )}
                            >
                              {met ? (
                                <Check
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              ) : (
                                <X aria-hidden="true" className="size-3.5" />
                              )}
                              <span className="sr-only">{words}</span>
                            </span>
                          );
                        })}
                      </span>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tfoot>
        </table>
      </div>
      {dayTargets.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Check aria-hidden="true" className="size-3.5 text-success" />
            meets the day&apos;s target
          </span>
          <span className="inline-flex items-center gap-1">
            <X aria-hidden="true" className="size-3.5 text-destructive" />
            misses it
          </span>
        </p>
      )}
      <section
        aria-labelledby={`${prefix}-cooking`}
        className="flex flex-col gap-1"
      >
        <h4 id={`${prefix}-cooking`} className="text-sm font-semibold">
          Cooking
        </h4>
        <ul
          className="flex flex-col gap-0.5 text-sm"
          data-testid="curator-plan-cooking"
        >
          {days.days.map((day) => {
            const list = days.cooks.filter((cook) => cook.day === day.day);
            if (list.length === 0) return null;
            return (
              <li key={day.day}>
                <span className="font-semibold">{day.weekday}:</span>{" "}
                {list
                  .map(
                    (cook) =>
                      `${cook.name} ×${cook.portions} portion${cook.portions === 1 ? "" : "s"}${cook.scale ? ` (scale ${cook.scale})` : ""}`,
                  )
                  .join("; ")}
              </li>
            );
          })}
        </ul>
      </section>
      {(days.kinds ?? []).length > 0 && (
        <section
          aria-labelledby={`${prefix}-kinds`}
          className="flex flex-col gap-1"
          data-testid="curator-plan-kinds"
        >
          <h4 id={`${prefix}-kinds`} className="text-sm font-semibold">
            You asked for
          </h4>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
            {(days.kinds ?? []).map((kind) => (
              <li key={kind.id} data-met={kind.ok ? "yes" : "no"}>
                {kindReportLine(kind)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(days.usual ?? []).length > 0 && (
        <section
          aria-labelledby={`${prefix}-usual`}
          className="flex flex-col gap-1"
          data-testid="curator-plan-usual"
        >
          <h4 id={`${prefix}-usual`} className="text-sm font-semibold">
            Your usual week
          </h4>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
            {(days.usual ?? []).map((night) => (
              <li key={night.day} data-how={night.how}>
                {usualReportLine(night)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {days.useUp && <UsesUp useUp={days.useUp} headingId={`${prefix}-use`} />}
      {days.shortfalls.length > 0 && (
        <section
          aria-labelledby={`${prefix}-short`}
          className="flex flex-col gap-1"
          data-testid="curator-plan-shortfalls"
        >
          <h4 id={`${prefix}-short`} className="text-sm font-semibold">
            Shortfalls
          </h4>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
            {days.shortfalls.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {(days.unmet ?? []).length > 0 && (
        <section
          aria-labelledby={`${prefix}-unmet`}
          className="flex flex-col gap-1"
          data-testid="curator-plan-unmet"
        >
          <h4 id={`${prefix}-unmet`} className="text-sm font-semibold">
            Nice to have, not met
          </h4>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
            {(days.unmet ?? []).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {days.assumed.length > 0 && (
        <section
          aria-labelledby={`${prefix}-assumed`}
          className="flex flex-col gap-1"
          data-testid="curator-plan-assumed"
        >
          <h4 id={`${prefix}-assumed`} className="text-sm font-semibold">
            Assumed
          </h4>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm text-muted-foreground">
            {days.assumed.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** R15: the foods it was asked to use up, each with the dishes that do. */
function UsesUp({ useUp, headingId }: { useUp: PlanUseUp; headingId: string }) {
  const unused = unusedWords(useUp);
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-1"
      data-testid="curator-plan-uses-up"
    >
      <h4 id={headingId} className="text-sm font-semibold">
        Uses up
      </h4>
      {useUp.used.length > 0 && (
        <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
          {useUp.used.map((each) => (
            <li key={each.food}>
              <span className="font-semibold">{each.food}:</span>{" "}
              {each.dishes
                .map((dish) => `${dish.name} (${dish.where})`)
                .join(", ")}
            </li>
          ))}
        </ul>
      )}
      {unused && <p className="text-sm text-muted-foreground">{unused}</p>}
    </section>
  );
}

/** The heads-up lines a days card shows itself (its shortfalls and assumed), taken out. */
export function withoutDaysNotes(
  headsUps: readonly string[],
  days: PlanDaysOutcome | undefined,
): string[] {
  if (!days) return [...headsUps];
  const shown = new Set([
    ...days.shortfalls,
    ...(days.unmet ?? []),
    ...days.assumed,
  ]);
  /* A line as listed ("- …"), or the first, whose dash `splitHeadsUp`'s
   * label takes with "**Heads up:**\n- ". */
  const said = (line: string) => line.trim().replace(/^[-*•]\s+/, "");
  return headsUps
    .map((body) =>
      body
        .split("\n")
        .filter((line) => !shown.has(said(line)))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
}
