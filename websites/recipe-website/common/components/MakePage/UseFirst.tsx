"use client";

import { useId, useMemo } from "react";
import Link from "next/link";
import { Button } from "@discontent/component-library/components/ui/button";
import { cn } from "@discontent/component-library/lib/utils";
import {
  daysHereText,
  firstToUse,
  freshSaysText,
  type UseFirstItem,
} from "../../util/freshKeeps";
import {
  analyzeMakeable,
  type MakeRecipe,
  type PreparedCorpus,
} from "../../util/makeable";
import { featuredLines } from "./makeMath";
import { FOCUS } from "./Tape";

/** Reached by keyboard, a control stops clear of the phone's bottom bar. */
const CLEAR = "max-sm:scroll-mb-[calc(6rem+var(--timer-tray,0px))]";

/** Things asked about at once, and recipes offered for them. */
const ITEMS = 6;
const RECIPES = 3;

/** The day each thing on the saved list went on it (`SavedInventoryProps`). */
export interface ShelfDays {
  since: Record<string, string>;
  /** Today on the cook's calendar, `YYYY-MM-DD`. */
  today: string;
  /** Set one thing's day: today without one. */
  setDay: (
    item: string,
    day?: string,
  ) => Promise<{ since: Record<string, string> } | { error: string }>;
}

interface Pick {
  recipe: MakeRecipe;
  uses: string[];
  /** How many required lines the counted list still misses. */
  missing: number;
}

/** "spinach", "spinach and lime", "spinach, lime and cream". */
function listed(names: string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The recipes in scope that use most of `items`, the nearest to makeable
 * first: with `items` on hand as well as `counted`, whichever list that is.
 */
export function recipesUsing({
  items,
  scoped,
  prepared,
  counted,
  staples,
}: {
  items: readonly string[];
  scoped: MakeRecipe[];
  prepared: PreparedCorpus;
  counted: readonly string[];
  staples: string[];
}): Pick[] {
  const uses = new Map<string, string[]>();
  for (const item of items) {
    /* The thing itself: a red onion could stand in for the scallions, and a
       recipe with one uses none of them up. */
    const lines = featuredLines(scoped, prepared, [item], false);
    for (const slug of lines?.keys() ?? []) {
      uses.set(slug, [...(uses.get(slug) ?? []), item]);
    }
  }
  const { canMake, oneAway, twoAway, further } = analyzeMakeable(
    scoped.filter(({ slug }) => uses.has(slug)),
    prepared,
    [...counted, ...items],
    { staples },
  );
  return [...canMake, ...oneAway, ...twoAway, ...further]
    .map(({ recipe, distance }) => ({
      recipe,
      uses: uses.get(recipe.slug) ?? [],
      missing: distance,
    }))
    .sort(
      (a, b) =>
        b.uses.length - a.uses.length ||
        a.missing - b.missing ||
        a.recipe.name.localeCompare(b.recipe.name),
    )
    .slice(0, RECIPES);
}

/**
 * "Use first" (docs/use-first.md): the fresh things on the saved list that
 * have been there longest against how long they usually keep, and the recipes
 * that use most of them. Signed in only, as the saved list is; nothing at all
 * when nothing is pressing.
 */
export function UseFirst({
  items,
  days,
  scoped,
  prepared,
  counted,
  staples,
  featured,
  busy,
  onFeature,
  onUsedUp,
  onGotMore,
}: {
  /** The saved list. */
  items: readonly string[];
  days: ShelfDays;
  scoped: MakeRecipe[];
  prepared: PreparedCorpus;
  /** The list the page counts from, and what it assumes. */
  counted: readonly string[];
  staples: string[];
  /** The ingredients the question already asks for. */
  featured: readonly string[];
  busy: boolean;
  onFeature: (item: string) => void;
  onUsedUp: (item: string, since: string) => void;
  onGotMore: (item: string, since: string) => void;
}) {
  const headingId = useId();
  const { first, over } = useMemo(
    () => firstToUse(items, days.since, days.today),
    [items, days.since, days.today],
  );
  const picks = useMemo(
    () =>
      recipesUsing({
        items: first.map(({ item }) => item),
        scoped,
        prepared,
        counted,
        staples,
      }),
    [first, scoped, prepared, counted, staples],
  );
  if (first.length + over.length === 0) return null;
  const row = (entry: UseFirstItem, late: boolean) => {
    const asked = featured.includes(entry.item);
    return (
      <li
        key={entry.item}
        data-testid="use-first-item"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5"
      >
        <span className="min-w-0 grow basis-44">
          {late ? (
            <span className="font-semibold">{entry.item}</span>
          ) : (
            <button
              type="button"
              aria-pressed={asked}
              title={`Recipes with ${entry.item}`}
              onClick={() => onFeature(entry.item)}
              className={cn(
                "min-h-7 font-semibold underline underline-offset-4",
                CLEAR,
                FOCUS,
              )}
            >
              {entry.item}
            </button>
          )}{" "}
          <span className="text-sm text-muted-foreground">
            {daysHereText(entry.days)} here. {freshSaysText(entry)}
          </span>
        </span>
        <span className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={CLEAR}
            disabled={busy}
            aria-label={`Used up the ${entry.item}`}
            onClick={() => onUsedUp(entry.item, entry.since)}
          >
            Used up
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={CLEAR}
            disabled={busy}
            aria-label={`Got more ${entry.item}`}
            onClick={() => onGotMore(entry.item, entry.since)}
          >
            Got more
          </Button>
        </span>
      </li>
    );
  };
  return (
    <section
      aria-labelledby={headingId}
      data-testid="make-use-first"
      className="mt-5 max-w-3xl rounded-md border border-border bg-card p-3 text-card-foreground"
    >
      <h2 id={headingId} className="m-0 text-base font-semibold">
        Use first
      </h2>
      {first.length > 0 && (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {first.slice(0, ITEMS).map((entry) => row(entry, false))}
        </ul>
      )}
      {picks.length > 0 && (
        <ul
          aria-label="Recipes that use them"
          className="mt-2 mb-0 grid list-none gap-1 p-0"
        >
          {picks.map(({ recipe, uses, missing }) => (
            <li key={recipe.slug} data-testid="use-first-recipe">
              <Link
                href={`/recipe/${recipe.slug}`}
                className={cn(
                  "font-semibold underline-offset-4 hover:underline",
                  CLEAR,
                  FOCUS,
                )}
              >
                {recipe.name}
              </Link>{" "}
              <span className="text-sm text-muted-foreground">
                uses {listed(uses)}
                {missing === 0
                  ? ", and you have the rest"
                  : `, ${missing} more to get`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {over.length > 0 && (
        <>
          <h3 className="mt-3 mb-0 text-sm font-semibold">
            Here longer than usual
          </h3>
          <p className="m-0 text-sm text-muted-foreground">
            Have a look before you use these.
          </p>
          <ul className="m-0 list-none divide-y divide-border p-0">
            {over.slice(0, ITEMS).map((entry) => row(entry, true))}
          </ul>
        </>
      )}
    </section>
  );
}
