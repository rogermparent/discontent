"use client";

/**
 * The ingredients laid out by prep group, up front (`docs/prep-groups.md`):
 * what goes in each bowl, one after another, before any step. The recipe
 * page and the cook view each draw a line their own way (`row`); the groups,
 * their order and their ticks are the same.
 */
import { useMemo, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@discontent/component-library/lib/utils";
import type { Ingredient } from "../../../controller/types";
import type { BowlWeights } from "../../../util/bowlWeight";
import { byPrepGroup, cookProgress } from "../../../state/kinds";
import { useAppState } from "../../../state/useAppState";
import {
  plainChoices,
  shownPath,
  type ShownPath,
} from "../../../util/alternatives";
import {
  prepElsewhere,
  prepList,
  prepTick,
  prepTitle,
  stepsLabel,
  type PrepList,
  type RecipePrep,
} from "../../../util/prepGroups";
import { BowlWeight, useBowls, WeighHint } from "./BowlWeight";

/** The groups on the reader's path, and whether they are what is shown. */
export function usePrepList(
  ingredients: readonly Ingredient[],
  prep: RecipePrep | undefined,
  path: ShownPath | undefined,
): { list?: PrepList; on: boolean } {
  const [on = false] = useAppState(byPrepGroup);
  const list = useMemo(
    () =>
      prep &&
      prepList(
        ingredients,
        prep,
        path ?? shownPath(plainChoices(prep.instructions, ingredients.length)),
      ),
    [ingredients, prep, path],
  );
  return { list, on };
}

/** "Prep groups", beside the scaler: on this device until it is pressed again. */
export function PrepToggle({ big = false }: { big?: boolean }) {
  const [on = false, setOn] = useAppState(byPrepGroup);
  return (
    <button
      type="button"
      aria-pressed={on}
      data-testid="prep-toggle"
      onClick={() => setOn(!on)}
      className={cn(
        "touch-tall inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm transition-colors print:hidden",
        big && "min-h-11",
        on
          ? "border-primary bg-card font-medium text-foreground"
          : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {on && <Check aria-hidden="true" className="size-4 text-primary" />}
      Prep groups
    </button>
  );
}

/** A check beside a group with every line of it ticked. */
export function PrepDone({ done }: { done: boolean }) {
  return done ? (
    <span
      data-testid="prep-done"
      className="inline-flex items-center gap-1 text-sm font-medium text-primary print:hidden"
    >
      <Check aria-hidden="true" className="size-4" />
      ready
    </span>
  ) : null;
}

export function PrepGroups({
  list,
  weights,
  lines,
  ticks,
  about,
  row,
  className,
  headingClassName,
}: {
  list: PrepList;
  /** What each line weighs (`RecipePrep.weights`). */
  weights?: BowlWeights;
  /** Each line as the reader sees it: a side picked, a swap in its place. */
  lines: readonly Ingredient[];
  /** Each line's tick (`ingredientTicks`). */
  ticks: readonly string[];
  about: string;
  /**
   * A line as an `<li>`, with its tick, where else it is used, and what goes
   * under it: its weight, in a group that is weighed.
   */
  row: (
    line: number,
    tick: string,
    note: string | undefined,
    weight: ReactNode | undefined,
  ) => ReactNode;
  className?: string;
  headingClassName?: string;
}) {
  const [kept] = useAppState(cookProgress, about);
  const gathered = new Set(kept?.gathered);
  const weigh = useBowls(list, weights, lines, ticks, kept?.gathered);
  const bowls = list.groups.map(weigh);
  return (
    <div data-testid="prep-groups" className={className}>
      {bowls.some(Boolean) && <WeighHint />}
      {list.groups.map((group, g) => {
        const own = group.lines.map((line) =>
          prepTick(list, ticks, line, group.key),
        );
        const title = prepTitle(group);
        return (
          <section
            key={group.key}
            aria-label={title}
            data-testid="prep-group"
            className="print:break-inside-avoid"
          >
            <h3
              className={cn(
                "flex flex-row flex-wrap items-baseline gap-x-2 font-semibold",
                headingClassName,
              )}
            >
              {title}
              {group.name && (
                <span className="font-mono text-xs font-medium text-muted-foreground">
                  {stepsLabel(group.steps).toLowerCase()}
                </span>
              )}
              <PrepDone done={own.every((tick) => gathered.has(tick))} />
            </h3>
            {group.notes.map((note) => (
              <p key={note} className="text-base text-muted-foreground">
                {note}
              </p>
            ))}
            <ul aria-label={title}>
              {group.lines.map((line, i) =>
                row(
                  line,
                  own[i],
                  prepElsewhere(list, line, group.key),
                  bowls[g] && (
                    <BowlWeight row={bowls[g][i]} done={gathered.has(own[i])} />
                  ),
                ),
              )}
            </ul>
          </section>
        );
      })}
      {list.rest.length > 0 && (
        <section aria-label="Not matched to a step" data-testid="prep-rest">
          <h3 className={cn("font-semibold", headingClassName)}>
            Not matched to a step
          </h3>
          <ul aria-label="Not matched to a step">
            {list.rest.map((line) =>
              row(line, ticks[line], undefined, undefined),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}
