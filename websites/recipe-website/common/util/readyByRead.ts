/**
 * A recipe's steps for "Ready by" (`readyBy.ts`), read on the server: the
 * dinner clock's own reader (`dinnerSteps.ts`), once for each path through
 * the recipe's alternatives.
 *
 * Two kinds of step are put in plainer words for that reader first, since a
 * wait it passes over would make the list start too late:
 *
 * - "Cool for 1 hour, then refrigerate for 4 hours" has two waits in one
 *   sentence, and the reader takes a sentence's long wait alone;
 * - a step that opens with "Freeze" reads to it as how to keep leftovers.
 *
 * What still isn't counted is quoted (`also`), never guessed.
 */
import type { InstructionEntry, Recipe } from "../controller/types";
import type { Choices, Picks } from "./alternatives";
import { stepMinutes } from "./dinnerClock";
import { clockTimerKeys, readClockSteps } from "./dinnerSteps";
import { isHeadsUp, sentences } from "./headsUp";
import { readPlanTimes } from "./planTimes";
import { THAW_SOURCE, readPrepSteps } from "./prepSteps";
import { readyPath, type ReadyRecipe, type ReadyRecipes } from "./readyBy";
import { readChoices, recipeOnPath } from "./readChoices";
import { cleanNotes } from "./recipeNotes";
import { stepNumbers } from "./stepNumbers";
import { findStepTimes } from "./timeText";

type Stored = Pick<
  Recipe,
  | "ingredients"
  | "instructions"
  | "notes"
  | "prepTime"
  | "cookTime"
  | "totalTime"
  | "recipeYield"
>;

/** Shorter than this, a recipe is started when it is wanted. */
export const SHORTEST_LISTED = 90;
/** More ways through a recipe than this aren't each read. */
const MOST_PATHS = 16;
const MOST_QUOTES = 3;

const longWait = (sentence: string) =>
  readPrepSteps({ instructions: [{ text: sentence }] })[0];
const timesSomething = (words: string) =>
  longWait(words) !== undefined || findStepTimes(words).length > 0;

/** What a second instruction in a sentence starts with. */
const NEXT_RE =
  /(?:\s*[;,]\s*(?:and\s+)?(?:then\s+)?|\s+(?:and\s+)?then\s+|\s+and\s+)(?=(?:bak|roast|broil|rest|sit|stand|cool|chill|refrigerat|freez|ris|proof|soak|marinat|simmer|boil|let|allow|leave|set|place|transfer|put|move|return|cover|cook)\w*\b)/gi;

/** A sentence with a long wait and another time, as a sentence for each. */
function apart(sentence: string): string[] {
  if (!longWait(sentence)) return [sentence];
  for (const match of sentence.matchAll(NEXT_RE)) {
    const first = sentence.slice(0, match.index);
    const second = sentence.slice(match.index + match[0].length);
    if (/\bor\s*$/i.test(first)) continue;
    if (!timesSomething(first) || !timesSomething(second)) continue;
    return [`${first}.`, ...apart(`Then ${second}`)];
  }
  return [sentence];
}

function plainer(text: string): string {
  const all = sentences(text);
  const split = all.flatMap(apart);
  const [first = ""] = split;
  const frozen =
    /^freeze\b/i.test(first) &&
    !/\b(?:weeks?|months?)\b/i.test(first) &&
    timesSomething(first);
  /* As it was where nothing changes: its own words are what is shown. */
  if (split.length === all.length && !frozen) return text;
  if (frozen) split[0] = `Then freeze${first.slice("freeze".length)}`;
  return split.join(" ");
}

const plainerSteps = (instructions: readonly InstructionEntry[] = []) =>
  instructions.map((entry): InstructionEntry =>
    "instructions" in entry
      ? {
          ...entry,
          instructions: (entry.instructions ?? []).map((step) => ({
            ...step,
            text: plainer(step.text ?? ""),
          })),
        }
      : { ...entry, text: plainer(entry.text ?? "") },
  );

/** Long waits the recipe mentions that the list doesn't count. */
function notCounted(
  recipe: Stored,
  counted: ReadonlySet<number>,
): NonNullable<ReadyRecipe["also"]> {
  const numbers = stepNumbers(recipe.instructions);
  const steps = (recipe.instructions ?? []).flatMap((entry, i) =>
    ("instructions" in entry ? (entry.instructions ?? []) : [entry]).map(
      ({ text }, j) => ({ text: text ?? "", step: numbers[i][j] }),
    ),
  );
  const said = new Set<string>();
  const all: Array<{ text: string; step?: number }> = [
    ...steps,
    ...cleanNotes(recipe.notes).map((text) => ({ text })),
  ];
  return all
    .flatMap(({ text, step }) =>
      sentences(text)
        .filter(
          (sentence) =>
            isHeadsUp(sentence) &&
            !(step && counted.has(step) && longWait(sentence)),
        )
        .map((sentence) => ({ text: sentence, ...(step ? { step } : {}) })),
    )
    .filter(({ text }) => !said.has(text) && said.add(text))
    .slice(0, MOST_QUOTES);
}

function readPath(stored: Stored, picks?: Picks): ReadyRecipe | undefined {
  const recipe = recipeOnPath(stored, picks);
  const clock = readClockSteps(
    { ...recipe, instructions: plainerSteps(recipe.instructions) },
    clockTimerKeys(stored, picks),
  );
  const { steps, unsure, preheats, guess, says } = clock;
  /* Nothing can say when to start a roast by the pound: no list, not a wrong
   * one. */
  if (unsure) return undefined;
  const long = steps.reduce((sum, step) => sum + stepMinutes(step), 0);
  if (long < SHORTEST_LISTED) return undefined;
  const waits = steps.filter(({ parts }) => parts.some(({ prep }) => prep));
  const cold = waits
    .filter(
      ({ parts, text }) =>
        parts.some(({ prep }) => prep?.kind === "chill") ||
        /\b(?:fridge|refrigerat\w*)\b/i.test(text),
    )
    .map(({ step }) => step);
  const thaw = readPrepSteps(recipe).filter(({ kind }) => kind === "thaw");
  const also = notCounted(recipe, new Set(waits.map(({ step }) => step)));
  return {
    steps: steps.map(({ timerKey: _timerKey, ...step }) => {
      void _timerKey;
      return step;
    }),
    ...(preheats ? { preheats } : {}),
    ...(guess === "none" ? { noTimes: true as const } : {}),
    ...(readPlanTimes(recipe).bake?.value.perBatch
      ? { perBatch: true as const }
      : {}),
    ...(says ? { says } : {}),
    ...(cold.length > 0 ? { cold } : {}),
    ...(thaw.length > 0 ? { thaw } : {}),
    ...(thaw.some(({ usda }) => usda) ? { usda: THAW_SOURCE } : {}),
    ...(also.length > 0 ? { also } : {}),
  };
}

/** Every way through the sets: one option of each. */
function everyPath({ sets }: Choices): Picks[] {
  return sets.reduce<Picks[]>(
    (all, { key, options }) =>
      all.flatMap((picks) =>
        options.map(({ slug }) => ({ ...picks, [key]: slug })),
      ),
    [{}],
  );
}

/**
 * The recipe for "Ready by", by path; `undefined` when there is nothing to
 * offer: too short to plan, no steps, or no way to time it.
 */
export function readReadyBy(stored: Stored): ReadyRecipes | undefined {
  const choices = readChoices(stored);
  const count = choices.sets.reduce((n, { options }) => n * options.length, 1);
  const out: ReadyRecipes = {};
  for (const picks of count > MOST_PATHS ? [{}] : everyPath(choices)) {
    const read = readPath(stored, picks);
    if (read) out[readyPath(choices, picks)] = read;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
