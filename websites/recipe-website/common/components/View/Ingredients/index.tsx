"use client";

import React from "react";

import Fraction from "fraction.js";
import { DrinkSpec, Ingredient } from "../../../controller/types";
import { joinSplitNumbers } from "../../../util/writtenNumbers";
import { Multiplyable } from "../Multiplier/Multiplyable";
import { useMultiplier } from "../Multiplier/Provider";
import { useUnits } from "../Units";
import {
  dilutionOunces,
  formatOunces,
  markOunces,
  ouncesToMl,
  sumOunces,
} from "../../../util/barUnits";
import StyledMarkdown from "@discontent/component-library/components/Markdown";
import { MultiplierInput } from "../Multiplier";
import { ScaleToFit } from "../Multiplier/ScaleToFit";
import { INGREDIENTS_ID } from "../JumpLinks";
import { cn } from "@discontent/component-library/lib/utils";
import {
  hasChoices,
  lineChoiceAt,
  optionOfLine,
  pathIngredients,
} from "../../../util/alternatives";
import { choiceSetId, offPath, useChoices } from "../Choices";
import { LineSides } from "../Choices/LineSides";
import { GramsEstimate, ShowGramsToggle } from "../Grams";
import { TickBox, useCookAbout } from "../Ticks";
import { prepTicks, type RecipePrep } from "../../../util/prepGroups";
import { PrepGroups, PrepToggle, usePrepList } from "../Prep";
import {
  ChangeableItem,
  ChangedByYou,
  ChangeLinesToggle,
  type PageLine,
} from "../ChangeLines";
import { ClearTicks } from "../Ticks/ClearTicks";
import { ingredientTicks } from "../Ticks/cookProgress";
import { ingredientId } from "./ingredientId";
import { SwapRow, useLineSwap } from "../Swaps";

export function IngredientItem({
  ingredient,
  type,
  shown = true,
  option,
  line,
  side,
  filled,
  about,
  tick,
  note,
  stored,
  anchor,
}: Ingredient & {
  /** `#ingredient-3`, so a line can be linked to (`ingredientId`). */
  anchor?: string;
  /** What the recipe itself says at `line`, for "Change a line". */
  stored?: string;
  /** Small words after the line. */
  note?: string;
  /** Whose tick its box is (`TickBox`). */
  about: string;
  tick: string;
  /** On the reader's path (45e): false for an option not chosen. */
  shown?: boolean;
  /** The option a heading starts, and its set's picker anchor (45e). */
  option?: { label: string; href: string };
  /** 51f: its place in the list, for "Show grams"' estimate. */
  line?: number;
  /** The side of an "X or Y" line it is shown on, by its place in the line. */
  side?: number;
  /**
   * 65k2: a line a plan row filled in: what stands there as written, and the
   * way back to it.
   */
  filled?: { label: string; onAsWritten: () => void };
}) {
  /* What is used instead today ("Out of it?"); never of a picked side, whose
     line says something else than the one the swap was read from. */
  const changed = side !== undefined || filled !== undefined;
  const swap = useLineSwap(changed ? undefined : line);
  // If the ingredient is a heading, render it as such
  if (type === "heading") {
    return (
      <li {...offPath(shown)}>
        <h3 className="my-2 text-lg font-semibold">
          <StyledMarkdown components={{ Multiplyable }}>
            {joinSplitNumbers(ingredient)}
          </StyledMarkdown>
        </h3>
        {/* An option's extras say so, with the way back to the picker. */}
        {option && (
          <p
            data-testid="choice-extras-note"
            className="-mt-1.5 mb-1 text-xs text-muted-foreground print:hidden"
          >
            Only for {option.label} ·{" "}
            <a
              href={option.href}
              className="underline underline-offset-2 hover:text-foreground"
            >
              choose another
            </a>
          </p>
        )}
      </li>
    );
  }

  // Otherwise, render the standard ingredient item. The Checkbox is a labelable
  // control, so clicking anywhere in the wrapping label toggles it.
  const label = (
    <label className="touch-tall my-2 flex flex-row flex-nowrap items-center gap-2 [--touch-z:-1] print:h-auto">
      <TickBox
        about={about}
        list="gathered"
        tick={tick}
        className="m-2 shrink-0"
      />
      <IngredientLineText ingredient={swap?.text ?? ingredient} />
      {filled && (
        <button
          type="button"
          data-testid="line-fill-as-written"
          className="shrink-0 rounded-sm text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground print:hidden"
          onClick={(event) => {
            /* Inside the line's label: don't tick its box as well. */
            event.preventDefault();
            filled.onAsWritten();
          }}
        >
          {`from the plan · show “${filled.label}”`}
        </button>
      )}
      {/* Worked out for the first thing the line names. */}
      {line !== undefined && !swap && !side ? (
        <GramsEstimate line={line} />
      ) : null}
      {note && (
        <span className="shrink-0 text-xs text-muted-foreground">{note}</span>
      )}
    </label>
  );
  const own: PageLine | undefined =
    line === undefined || stored === undefined
      ? undefined
      : { place: { part: "ingredient", index: line }, stored, about, tick };
  return (
    <ChangeableItem
      line={own}
      {...(anchor ? { id: anchor } : {})}
      className={cn(
        "pointer-coarse:isolate",
        anchor &&
          "scroll-mt-[calc(var(--sticky-chrome-offset)+10rem)] rounded-md data-linked:bg-accent data-linked:text-accent-foreground lg:scroll-mt-32",
      )}
      {...offPath(shown)}
    >
      {line === undefined || changed ? (
        label
      ) : (
        <SwapRow line={line} about={about} tick={tick}>
          {label}
        </SwapRow>
      )}
      {line !== undefined && <LineSides line={line} className="mb-3 pl-10" />}
      {own && <ChangedByYou line={own} className="-mt-1 mb-2 pl-10" />}
    </ChangeableItem>
  );
}

/**
 * One ingredient line as the reader sees it: scaled by the multiplier, in the
 * reader's unit. `markOunces` moves an amount's `oz` into its tag so the unit
 * toggle can rewrite both (27c); the stored line is untouched. Shared with a
 * step's "Uses" list (42c1), so a line reads the same in both places.
 */
export function IngredientLineText({ ingredient }: { ingredient: string }) {
  return (
    <StyledMarkdown components={{ Multiplyable }}>
      {markOunces(ingredient)}
    </StyledMarkdown>
  );
}

/**
 * "Batching? Stir in about N oz water…" (27c) — shown when a shaken or stirred
 * drink is scaled up, because a batch made ahead gets no dilution from the
 * shaker. N is the scaled volume of the oz lines times ~20% (stirred) or ~25%
 * (shaken), in the reader's unit (ml stays ml; parts, which do not scale,
 * never get here because the multiplier is off).
 */
export function BatchingNote({
  ingredients,
  drink,
}: {
  ingredients: Ingredient[];
  drink?: DrinkSpec;
}) {
  const [{ multiplier }] = useMultiplier();
  const { mode } = useUnits();
  const method = drink?.method;
  if (method !== "shake" && method !== "stir") return null;
  if (!multiplier || multiplier.compare(1) <= 0 || mode === "parts") {
    return null;
  }
  const total = sumOunces(ingredients.map(({ ingredient }) => ingredient));
  if (total.compare(0) <= 0) return null;
  const water = dilutionOunces(total.mul(multiplier), method);
  if (water <= 0) return null;
  const amount =
    mode === "ml"
      ? `${ouncesToMl(water)} ml`
      : `${formatOunces(new Fraction(water))} oz`;
  return (
    <p
      data-testid="batching-note"
      className="my-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground print:hidden"
    >
      Batching? Stir in about {amount} water (~20% dilution stirred / ~25%
      shaken), chill, and pour over ice or serve up.
    </p>
  );
}

export function Ingredients({
  slug,
  ingredients,
  prep,
  drink,
  actions,
  footer,
  className,
}: {
  /** The recipe's: what its ticks are kept under. */
  slug: string;
  ingredients?: Ingredient[];
  /** The groups its steps name, when any does. */
  prep?: RecipePrep;
  drink?: DrinkSpec;
  /** Placement in the recipe page's grid (42c1). */
  className?: string;
  /**
   * Extra controls beside the scaler — the editor's "Add to list" (35d).
   * Rendered inside the recipe's `MultiplierProvider`, so they can read the
   * scale the reader set. The export passes none.
   */
  actions?: React.ReactNode;
  /** 58b: the Nutrition panel, last in the rail, under the list it counts. */
  footer?: React.ReactNode;
}) {
  const about = useCookAbout(slug);
  const ticks = ingredientTicks(ingredients ?? []);
  /* 45e: the lines on the reader's path; the others stay, hidden on screen. */
  const context = useChoices();
  const shownLines = context?.path.lines;
  const optionAt = (line: number) => {
    if (!context || !hasChoices(context.choices)) return undefined;
    const owner = optionOfLine(context.choices, line);
    if (!owner || owner.option.ingredientLines[0] !== line) return undefined;
    return {
      label: owner.option.label,
      href: `#${choiceSetId(owner.set.key)}`,
    };
  };
  /* 65k: the picked side of an "X or Y" line, alone. */
  const pathLines = pathIngredients(ingredients ?? [], context?.path);
  const filledAt = (line: number) => {
    if (!context?.path.filled?.includes(line)) return undefined;
    const defaults = (context.choices.fills ?? [])
      .filter((def) => context.fills[def.key])
      .flatMap((def) => def.lines.filter((each) => each.line === line))
      .map((each) => each.words);
    return { label: defaults.join(", "), onAsWritten: context.clearFills };
  };
  const sideAt = (line: number) => {
    const choice = context && lineChoiceAt(context.choices, line);
    const picked = choice && context.path.picks[choice.key];
    return picked
      ? choice.sides.findIndex((side) => side.slug === picked)
      : undefined;
  };
  const { list: prepGroups, on: byGroup } = usePrepList(
    ingredients ?? [],
    prep,
    context?.path,
  );
  /* By group, an amount split over two has a tick in each. */
  const shownTicks =
    prepGroups && byGroup ? prepTicks(prepGroups, ticks) : ticks;
  const shownIngredients = shownLines
    ? pathLines.filter((_, i) => shownLines[i] !== false)
    : pathLines;

  return (
    ingredients && (
      <section
        className={cn(
          "mx-auto mb-2 w-full max-w-xl rounded-lg border border-border bg-card px-4 py-1 print:w-96 print:border-0 print:text-sm",
          /*
           * 42c1: from `lg` the whole column is the side rail beside the
           * steps, pinned while they scroll — the same rail as /make's shelf
           * (`MakePage/InventoryPanel.tsx`). Plain `sticky`, not
           * `.sticky-chrome`: like portfolio's index plate it stays pinned
           * when the masthead releases, and offsets by
           * `--sticky-chrome-offset` — the masthead's height while it pins,
           * 0 once it releases (a short viewport, or Sticky headers off). A
           * rail taller than the viewport scrolls inside itself, or its last
           * lines could not be reached until the steps ran out.
           */
          "lg:sticky lg:top-[calc(var(--sticky-chrome-offset)+1rem)] lg:mx-0 lg:mb-0 lg:max-h-[calc(100vh-var(--sticky-chrome-offset)-2rem)] lg:max-w-none lg:overflow-y-auto print:static print:max-h-none print:overflow-visible",
          className,
        )}
      >
        {/* Heading + scaler pin just below the masthead while the column is in
            view, so the scaler stays reachable without the old full-width bar.
            Contained (not page-wide). `sticky-chrome` (never `sticky` — see
            theme.css) means it follows the reader's sticky-header policy and
            releases in lockstep with the masthead on a short viewport; `top` is
            then inert, which is why it can keep reading `--header-height`
            rather than the offset var. `print:static` still wins, and now it is
            what makes print beat the components layer. From `lg` the rail
            scrolls itself, so the header pins to the rail's top (`lg:top-0`). */}
        <div className="sticky-chrome top-[var(--header-height)] z-10 -mx-4 mb-2 border-b border-border bg-card px-4 pt-2 pb-2 lg:top-0 print:static print:mx-0 print:border-0 print:px-0 print:pb-0">
          <div className="flex min-h-8 flex-row flex-wrap items-center justify-between gap-2">
            {/* 39c: the jump row's target; the margin clears the masthead. */}
            <h2
              id={INGREDIENTS_ID}
              className="scroll-mt-[calc(var(--sticky-chrome-offset)+1rem)] text-xl font-bold"
            >
              Ingredients
            </h2>
            {/* Up here, not with the scaler: a third row of controls would
                make the pinned header taller on a phone. */}
            <div className="flex flex-row items-center gap-2 print:hidden">
              <ScaleToFit />
            </div>
          </div>
          <div className="mt-2 flex flex-row flex-wrap items-center gap-2">
            <MultiplierInput fit={false} />
            {/* 51f: the bank's grams, at view time. */}
            <ShowGramsToggle />
            {prep && <PrepToggle />}
          </div>
        </div>
        {prepGroups && byGroup ? (
          <PrepGroups
            list={prepGroups}
            ticks={ticks}
            about={about}
            headingClassName="mt-3 text-lg"
            className="mb-2 text-lg print:text-sm"
            row={(line, tick, note) => (
              <IngredientItem
                key={line}
                ingredient={pathLines[line].ingredient}
                line={line}
                side={sideAt(line)}
                filled={filledAt(line)}
                about={about}
                tick={tick}
                note={note}
                stored={ingredients?.[line].ingredient}
                /* A line split over two groups is in each: no one place. */
                {...(tick === ticks[line]
                  ? { anchor: ingredientId(line + 1) }
                  : {})}
              />
            )}
          />
        ) : (
          <ul aria-label="Ingredients" className="text-lg print:text-sm">
            {pathLines.map(({ ingredient, type }, i) => (
              <IngredientItem
                key={i}
                ingredient={ingredient}
                type={type}
                shown={shownLines?.[i] !== false}
                option={type === "heading" ? optionAt(i) : undefined}
                line={i}
                side={sideAt(i)}
                filled={filledAt(i)}
                about={about}
                tick={ticks[i]}
                stored={ingredients?.[i].ingredient}
                {...(type === "heading" ? {} : { anchor: ingredientId(i + 1) })}
              />
            ))}
          </ul>
        )}
        {/* Under the list: in the pinned header a thumb met it all the way
            down the page. */}
        <ClearTicks
          about={about}
          list="gathered"
          ticks={shownTicks}
          of="ingredients"
          className="my-2"
        />
        <ChangeLinesToggle className="my-2" />
        <BatchingNote ingredients={shownIngredients ?? []} drink={drink} />
        {/* Below the list, not in the sticky header: a result line there
            would ride along over the recipe. */}
        {actions && <div className="my-2 print:hidden">{actions}</div>}
        {footer}
      </section>
    )
  );
}
