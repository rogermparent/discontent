/**
 * What a cook has ticked on a recipe: the steps done and the ingredient lines
 * gathered, one set for the recipe's page and its cook view, plus where the
 * cook view is. It is the app's stored state (`state/kinds.ts`,
 * `cookProgress`), by the rules of the recipe's scale: 12 hours from the last
 * change, in every tab and window, and gone at sign-out.
 *
 * A tick is kept by the words it is on, not by its place, so a line added to
 * the recipe meanwhile moves nobody's tick to its neighbour.
 */

import type { Ingredient, InstructionEntry } from "../../../controller/types";
import { appState } from "../../../state/appState";
import { cookProgress, type CookProgress } from "../../../state/kinds";
import {
  cookPicks,
  hasChoices,
  pathKey,
  type Choices,
  type Picks,
} from "../../../util/alternatives";
import { markTicks } from "./cookClock";

export const NO_PROGRESS: CookProgress = { done: [], gathered: [] };

/**
 * What the ticks are about: the recipe, and the path through its alternatives
 * (45e: `then-make=bagels`, an "All" read as the default, as the cook view
 * does), so each option keeps its own.
 */
export function cookAbout(
  slug: string,
  choices?: Choices,
  picks?: Picks,
): string {
  return choices && hasChoices(choices)
    ? `${slug}|${pathKey(choices, cookPicks(choices, picks))}`
    : slug;
}

/** A name for each text: itself, and a repeat with its number. */
export function tickKeys(texts: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    return count === 1 ? text : `${text}\n${count}`;
  });
}

export const ingredientTicks = (ingredients: readonly Ingredient[]) =>
  tickKeys(ingredients.map(({ ingredient }) => ingredient));

/** Every step's, by entry and place in it, on the reader's path or not. */
export function stepTicks(
  instructions: readonly InstructionEntry[] = [],
): string[][] {
  const entries = instructions.map((entry) =>
    "instructions" in entry ? (entry.instructions ?? []) : [entry],
  );
  const keys = tickKeys(entries.flat().map(({ text }) => text));
  let next = 0;
  return entries.map((steps) => keys.slice(next, (next += steps.length)));
}

/** The first step not yet done, or the last step when every one is. */
export function firstOpenStep(
  done: ReadonlySet<number>,
  steps: number,
): number {
  for (let i = 0; i < steps; i++) if (!done.has(i)) return i;
  return Math.max(0, steps - 1);
}

/** Changes what is kept; nothing ticked or set is nothing kept. */
export function changeProgress(
  about: string,
  update: (kept: CookProgress) => CookProgress,
): void {
  const before = appState().get(cookProgress, about) ?? NO_PROGRESS;
  const next = update(before);
  markTicks(about, before, next);
  const empty =
    next.done.length === 0 &&
    next.gathered.length === 0 &&
    next.step === undefined &&
    next.layout === undefined;
  appState().set(cookProgress, about, empty ? undefined : next);
}

export type TickList = "done" | "gathered";

export function toggled(
  kept: CookProgress,
  list: TickList,
  tick: string,
): CookProgress {
  const ticks = kept[list];
  return {
    ...kept,
    [list]: ticks.includes(tick)
      ? ticks.filter((each) => each !== tick)
      : [...ticks, tick],
  };
}

/**
 * The tick of a line whose words were changed, on its new words, and so its
 * ticks in the prep groups (`prepTick`).
 */
export function moveTick(
  about: string,
  list: TickList,
  was: string,
  now: string,
): void {
  const ofLine = (tick: string) => tick === was || tick.startsWith(`${was}\n@`);
  if (!appState().get(cookProgress, about)?.[list].some(ofLine)) return;
  changeProgress(about, (kept) => ({
    ...kept,
    [list]: kept[list].map((tick) =>
      ofLine(tick) ? now + tick.slice(was.length) : tick,
    ),
  }));
}

/**
 * Steps ticked anywhere but on the cook view's one step: it next opens at the
 * first one not done, wherever it was before.
 */
export const stepElsewhere = (kept: CookProgress): CookProgress => ({
  ...kept,
  step: undefined,
});
