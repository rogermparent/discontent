/**
 * One line of a recipe changed on its own: an ingredient ("2 tsp salt" to
 * "1 tsp salt") or a step, without the whole edit form.
 *
 * The reader's page may be old, so a change names the line it was read as
 * (`was`, the stored text). It lands on that line only: at the place it was,
 * or, when lines moved, at the one other place that still says it. Anything
 * else is refused, and the recipe left as it is.
 *
 * What hangs on the line goes with it:
 *
 * - **Which numbers scale.** The person types plain words; each number keeps
 *   the setting it had (`carryScaling`), and a new one is read as the form
 *   reads it.
 * - **A step's stored `uses`**, and its prep groups'. They are names. Where the new words answer to
 *   none of them ("butter" now "olive oil"), the name is rewritten.
 * - **Fill-ins** whose words are still in the line; the rest are reported.
 *
 * A heading is never changed here: options and sections are matched by its
 * words. Pure; `editor/controller/curation/changeLine.ts` reads and writes.
 */
import { normalizeLineEndings } from "@discontent/component-library/components/Markdown/normalize";
import type {
  Ingredient,
  Instruction,
  InstructionEntry,
  Recipe,
} from "../controller/types";
import { detectHeading } from "./detectHeading";
import { carryFills, cleanLineFills, type IngredientFill } from "./fills";
import { createIngredient } from "./parseIngredients";
import { carryScaling, lineNumbers } from "./scalingMarks";
import {
  lineNames,
  stepSection,
  stepUses,
  usesLine,
  usesName,
} from "./stepIngredients";
import { stepNumbers } from "./stepNumbers";

/** Which line: its place in the stored recipe. */
export type LinePlace =
  | { part: "ingredient"; index: number }
  /** `step` is the place in a group; 0 for a step of its own. */
  | { part: "step"; entry: number; step: number };

/** The line a reader picked: where it is, and the stored text the page has. */
export interface HeldLine {
  place: LinePlace;
  stored: string;
}

export interface LineChange {
  place: LinePlace;
  /** The stored text the reader's page had. */
  was: string;
  /** The words typed. */
  text: string;
  /** `text` is a stored line to put back exactly as it was (Undo). */
  exact?: boolean;
  /** An ingredient's fill-ins to put back with it. */
  fills?: IngredientFill[];
}

export const LINE_TEXT_MAX = { ingredient: 500, step: 5000 } as const;

export type LineProblem =
  | "empty"
  | "long"
  /** The words read as a section heading. */
  | "heading"
  /** The line says something else now, or is gone. */
  | "changed";

export type LineAnswer =
  | { ok: false; problem: LineProblem }
  | {
      ok: true;
      recipe: Recipe;
      /** Nothing to write. */
      same: boolean;
      place: LinePlace;
      /** The stored line, before and after. */
      was: string;
      text: string;
      /** The fill-ins it had, to put back; absent for none. */
      wasFills?: IngredientFill[];
      /** Fill-ins whose words the new line lost, by name. */
      lostFills: string[];
      /** Page numbers of the steps that used the line and no longer name it. */
      lostSteps: number[];
    };

/** What a person edits: the line without its scaling tags. */
export function lineWords(stored: string): string {
  return lineNumbers(stored).plain;
}

const stepsOf = (entry: InstructionEntry): readonly Instruction[] =>
  "instructions" in entry ? (entry.instructions ?? []) : [entry];

/** Where a line that says `was` is now: its own place, else the only other. */
function find<T>(
  all: readonly T[],
  says: (one: T) => boolean,
  isHere: (one: T) => boolean,
): T | undefined {
  const saying = all.filter(says);
  return saying.find(isHere) ?? (saying.length === 1 ? saying[0] : undefined);
}

/** The stored form of an ingredient typed over `was`, on one line. */
function ingredientText(was: string, text: string): string | undefined {
  const next = createIngredient(text.replace(/\s+/g, " ").trim())?.ingredient;
  return next === undefined ? undefined : carryScaling(was, next);
}

/** Each step with its stored `uses`, and its prep groups', still naming line `index`. */
function renameUses(
  instructions: InstructionEntry[],
  before: readonly Ingredient[],
  after: readonly Ingredient[],
  index: number,
): InstructionEntry[] {
  const namesBefore = lineNames(before);
  const namesAfter = lineNames(after);
  const renamed = (step: Instruction, section: string): Instruction => {
    let moved = false;
    const rename = (name: string) => {
      if (usesLine(before, name, section, namesBefore) !== index) return name;
      if (usesLine(after, name, section, namesAfter) === index) return name;
      moved = true;
      return usesName(after, index, "", section, namesAfter);
    };
    const uses = step.uses?.map(rename);
    const prep = step.prep?.map((group) =>
      group.uses ? { ...group, uses: group.uses.map(rename) } : group,
    );
    return moved
      ? { ...step, ...(uses ? { uses } : {}), ...(prep ? { prep } : {}) }
      : step;
  };
  return instructions.map((entry) => {
    const section = stepSection(entry);
    return "instructions" in entry
      ? {
          ...entry,
          instructions: (entry.instructions ?? []).map((step) =>
            renamed(step, section),
          ),
        }
      : renamed(entry, section);
  });
}

function changeIngredient(
  recipe: Recipe,
  index: number,
  { was, text, exact, fills }: LineChange,
): LineAnswer {
  const before = recipe.ingredients ?? [];
  const found = find(
    before.map((line, at) => ({ line, at })),
    ({ line }) => line.type !== "heading" && line.ingredient === was,
    ({ at }) => at === index,
  );
  if (!found) return { ok: false, problem: "changed" };
  const next = exact ? text : ingredientText(was, text);
  if (!next) return { ok: false, problem: "empty" };
  if (detectHeading(lineWords(next))) return { ok: false, problem: "heading" };
  const { at, line } = found;
  const { fills: wasFills, ...rest } = line;
  const changed: Ingredient = { ...rest, ingredient: next };
  const kept = fills ? cleanLineFills(fills, next).kept : undefined;
  const after = before.map((other, i) =>
    i !== at
      ? other
      : kept
        ? { ...changed, ...(kept.length ? { fills: kept } : {}) }
        : carryFills(changed, line),
  );
  const instructions = recipe.instructions ?? [];
  const steps = renameUses(instructions, before, after, at);
  const usedBefore = stepUses(before, instructions);
  const usedAfter = stepUses(after, steps);
  const numbers = stepNumbers(instructions);
  const has = new Set((after[at].fills ?? []).map(({ name }) => name));
  return {
    ok: true,
    recipe: {
      ...recipe,
      ingredients: after,
      ...(recipe.instructions ? { instructions: steps } : {}),
    },
    same: next === was && has.size === (wasFills?.length ?? 0),
    place: { part: "ingredient", index: at },
    was,
    text: next,
    ...(wasFills?.length ? { wasFills } : {}),
    lostFills: (wasFills ?? [])
      .map(({ name }) => name)
      .filter((name) => !has.has(name)),
    lostSteps: usedBefore.flatMap((entry, i) =>
      entry.flatMap((lines, j) =>
        lines.includes(at) && !usedAfter[i][j].includes(at)
          ? [numbers[i][j]]
          : [],
      ),
    ),
  };
}

function changeStep(
  recipe: Recipe,
  here: { entry: number; step: number },
  { was, text, exact }: LineChange,
): LineAnswer {
  const instructions = recipe.instructions ?? [];
  const found = find(
    instructions.flatMap((entry, i) =>
      stepsOf(entry).map((step, j) => ({ step, entry: i, at: j })),
    ),
    ({ step }) => step.text === was,
    ({ entry, at }) => entry === here.entry && at === here.step,
  );
  if (!found) return { ok: false, problem: "changed" };
  /* A step's numbers are never tagged by themselves: a new one stays plain. */
  const next = exact
    ? text
    : carryScaling(was, normalizeLineEndings(text).trim());
  const changed: Instruction = { ...found.step, text: next };
  return {
    ok: true,
    recipe: {
      ...recipe,
      instructions: instructions.map((entry, i) =>
        i !== found.entry
          ? entry
          : "instructions" in entry
            ? {
                ...entry,
                instructions: entry.instructions.map((step, j) =>
                  j === found.at ? changed : step,
                ),
              }
            : changed,
      ),
    },
    same: next === was,
    place: { part: "step", entry: found.entry, step: found.at },
    was,
    text: next,
    lostFills: [],
    lostSteps: [],
  };
}

/** The recipe with one line changed, or why not. */
export function changeLine(recipe: Recipe, change: LineChange): LineAnswer {
  const { place, text } = change;
  if (!text.trim()) return { ok: false, problem: "empty" };
  if (lineWords(text).length > LINE_TEXT_MAX[place.part]) {
    return { ok: false, problem: "long" };
  }
  return place.part === "ingredient"
    ? changeIngredient(recipe, place.index, change)
    : changeStep(recipe, place, change);
}
