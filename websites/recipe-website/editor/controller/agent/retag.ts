/**
 * 65b (a05, Roger: "Make it so it's okay to make a mistake and re parse
 * later"): a stored recipe's code-read tags read again from its current
 * name, lines and times — the same readings an online import's tags pass
 * (`askTags.ts`) — as a diff a person approves, never a silent write.
 *
 * - **Adds.** `vegetarian` on a savory dish (it carries a main, side,
 *   salad, soup, sandwich or snack course, and no dessert, bread, sauce or
 *   drink) whose name and lines name no meat or fish — a line that leaves a
 *   vegetarian choice ("chicken or vegetable broth") or an option of a set
 *   of alternatives with a meatless option does not count
 *   (`vegetarianReading`); `quick` on a recipe whose own time is 30 minutes
 *   or less (the term's definition), not a drink.
 * - **Doubts.** A tag code writes that the recipe now reads against:
 *   `vegetarian` with meat or fish on a line that offers no choice, `quick`
 *   with a time over 30 minutes, an ingredient tag (`chicken`, `seafood`,
 *   `beans`…) that neither the name nor any line shows. A tag carries no
 *   record of who added it, so a doubt is never removed unless the caller
 *   asks (`remove`) — a person's own tag is never taken silently.
 * - Never touched: course and cuisine (they come from the ask's words or
 *   the page's category, which a stored recipe does not keep), and every
 *   tag outside code's vocabulary.
 */
import type { Recipe } from "recipe-website-common/controller/types";
import { tagSlug } from "recipe-website-common/controller/tagSlug";
import { stripMarkup } from "recipe-website-common/util/ingredientNames";
import { readChoices } from "recipe-website-common/util/readChoices";
import {
  leavesVegetarianChoice,
  namesMeatOrFish,
  pageTags,
  quickByTime,
  vegetarianNote,
  vegetarianReading,
  type TagPage,
} from "./intents/askTags";
import { draftTime, timeWords } from "./intents/onlineFacts";

/** The tags `retagRecipe` reads: what code writes and a recipe can settle. */
export const RETAG_TAGS: readonly string[] = [
  "vegetarian",
  "quick",
  "seafood",
  "chicken",
  "turkey",
  "beef",
  "pork",
  "tofu",
  "beans",
  "eggs",
];

/** Courses a vegetarian dish is (the term: mains, sides, salads…). */
const SAVORY_COURSES = ["main", "side", "salad", "soup", "sandwich", "snack"];
/** …and those where "vegetarian" is not applied (sweets, breads, sauces). */
const NOT_VEGETARIAN_COURSES = ["dessert", "bread", "sauce", "pies", "drink"];
/** Ingredient tags that say a dish is meat or fish. */
const MEAT_TAGS = ["seafood", "chicken", "turkey", "beef", "pork"];
const INGREDIENT_TAGS = [...MEAT_TAGS, "tofu", "beans", "eggs"];

export interface RetagChange {
  tag: string;
  /** Why, in words ("its total time is 25 min"). */
  why: string;
}

export interface RetagDiff {
  /** Tags code would write that the recipe lacks. */
  add: RetagChange[];
  /** Tags of code's vocabulary that the recipe now reads against. */
  doubts: RetagChange[];
}

type RetagRecipe = Pick<Recipe, "name"> &
  Partial<
    Pick<
      Recipe,
      | "tags"
      | "ingredients"
      | "instructions"
      | "totalTime"
      | "prepTime"
      | "cookTime"
    >
  > & { drink?: unknown };

/**
 * The lines of each option of a set of alternatives that has a meatless
 * option (and so a vegetarian path), and the words that say which.
 */
export function choiceFreeLines(
  recipe: Pick<Recipe, "ingredients" | "instructions">,
  lines: readonly string[],
): TagPage["choiceFree"] {
  const choices = readChoices(recipe);
  const free = new Set<number>();
  const because: string[] = [];
  for (const set of choices.sets) {
    const meatless = (indexes: readonly number[]) =>
      indexes.every(
        (index) =>
          !namesMeatOrFish(lines[index] ?? "") ||
          leavesVegetarianChoice(lines[index] ?? ""),
      );
    const option = set.options.find((each) => meatless(each.ingredientLines));
    const meaty = set.options.some((each) => !meatless(each.ingredientLines));
    if (!option || !meaty) continue;
    for (const each of set.options) {
      for (const index of each.ingredientLines) free.add(index);
    }
    because.push(`the “${option.label}” option of “${set.label}”`);
  }
  return free.size > 0
    ? { lines: free, because: because.join(", ") }
    : undefined;
}

/**
 * A recipe's diff (`only`: just these tags). With `known` (the content's
 * tags, `knownTags`), an add is only ever one of them: nothing is coined.
 */
export function retagRecipe(
  recipe: RetagRecipe,
  {
    only,
    known,
  }: { only?: readonly string[]; known?: ReadonlySet<string> } = {},
): RetagDiff {
  const wanted = (tag: string) => !only || only.includes(tag);
  const addable = (tag: string) => wanted(tag) && (!known || known.has(tag));
  const carried = new Set((recipe.tags ?? []).map(tagSlug));
  const lines = (recipe.ingredients ?? []).map((line) =>
    stripMarkup(line.ingredient ?? "").trim(),
  );
  const page: TagPage = {
    name: recipe.name,
    lines,
    ...(recipe.instructions
      ? (() => {
          const choiceFree = choiceFreeLines(
            {
              ingredients: recipe.ingredients ?? [],
              instructions: recipe.instructions,
            },
            lines,
          );
          return choiceFree ? { choiceFree } : {};
        })()
      : {}),
  };
  const drink = recipe.drink !== undefined || carried.has("drink");
  const add: RetagChange[] = [];
  const doubts: RetagChange[] = [];

  if (wanted("vegetarian") && lines.length > 0) {
    const reading = vegetarianReading(page);
    if (carried.has("vegetarian") && !reading.vegetarian) {
      doubts.push({
        tag: "vegetarian",
        why: `${reading.against === recipe.name ? "its name" : `“${reading.against}”`} names meat or fish, with no vegetarian choice`,
      });
    }
    if (
      addable("vegetarian") &&
      !carried.has("vegetarian") &&
      reading.vegetarian &&
      !drink &&
      SAVORY_COURSES.some((tag) => carried.has(tag)) &&
      !NOT_VEGETARIAN_COURSES.some((tag) => carried.has(tag)) &&
      !MEAT_TAGS.some((tag) => carried.has(tag))
    ) {
      const note = vegetarianNote(reading);
      add.push({
        tag: "vegetarian",
        why: `a savory dish whose name and lines name no meat or fish${note ? ` (${note})` : ""}`,
      });
    }
  }

  if (wanted("quick")) {
    const time = draftTime(recipe as unknown as Record<string, unknown>);
    if (
      carried.has("quick") &&
      time &&
      !quickByTime(time) &&
      time.minutes > 30
    ) {
      doubts.push({ tag: "quick", why: `its time is ${timeWords(time)}` });
    }
    if (
      addable("quick") &&
      !carried.has("quick") &&
      !drink &&
      quickByTime(time)
    ) {
      add.push({ tag: "quick", why: `its time is ${timeWords(time!)}` });
    }
  }

  if (lines.length > 0) {
    for (const tag of INGREDIENT_TAGS) {
      if (!wanted(tag) || !carried.has(tag)) continue;
      if (pageTags([tag], page).length === 0) {
        doubts.push({ tag, why: `neither its name nor a line names it` });
      }
    }
  }
  return { add, doubts };
}

/**
 * The tags a recipe carries once a diff is applied: its own, in order, the
 * adds after them, and — only with `remove` — the doubts taken off.
 */
export function retaggedTags(
  tags: readonly string[],
  diff: RetagDiff,
  { remove = false }: { remove?: boolean } = {},
): string[] {
  const off = new Set(remove ? diff.doubts.map((change) => change.tag) : []);
  const kept = tags.filter((tag) => !off.has(tagSlug(tag)));
  const have = new Set(kept.map(tagSlug));
  return [
    ...kept,
    ...diff.add.map((change) => change.tag).filter((tag) => !have.has(tag)),
  ];
}
