/**
 * 65i2: a "get it ready to cook" ask read in code (`readyAsk`): the recipes
 * it names, or none. Its own module, with no intent's imports, so the
 * intent guess (`guess.ts`) routes on it — a ready ask is exactly what this
 * reads, never an ask that only says "ready" or "group".
 */

/** The ask as the rules read it: lower case, plain quotes, single spaces. */
const plainAsk = (ask: string) =>
  ask.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

/** What a ready ask names: the recipes, in its words. */
export interface ReadyAsk {
  /** "the fruit pizza and the linzer cookies". */
  dishes: string;
}

/** Words that may lead an ask and are no part of it (as 56c's). */
const LEAD =
  "(?:(?:please|pls|ok|okay|hey|so|now|also|then|and|actually|can you|could you|would you|will you|i want to|i'?d like to|let'?s|help me)[\\s,]+)*";

/** "to cook", "for cook mode", "for the cook view", "for cooking". */
const FOR_COOKING =
  "(?:to\\s+cook|for\\s+(?:the\\s+)?cook(?:ing)?(?:\\s+(?:mode|view))?)";

/** Ingredients and/or steps, as a group ask names them. */
const LISTS =
  "(?:(?:the|its|their|all\\s+the)\\s+)?(?:ingredients?(?:\\s+lines)?|steps|instructions)(?:\\s+and\\s+(?:the\\s+)?(?:ingredients|steps|instructions))?";

/** The ready shapes, each with the recipes' words as its one group. */
const SHAPES: readonly RegExp[] = [
  /* "get the pernil ready to cook", "get my lasagna ready for cook mode",
   * "make the pernil cook-ready", "get X all set for the cook view" */
  new RegExp(
    `^${LEAD}(?:get|make|have|set)\\s+(.+?)\\s+(?:all\\s+)?(?:ready|set(?:\\s+up)?|prepped)\\s+${FOR_COOKING}$`,
  ),
  new RegExp(`^${LEAD}(?:get|make)\\s+(.+?)\\s+cook[- ]ready$`),
  /* "ready my lasagna for cook mode", "set up the pernil for cook mode" */
  new RegExp(
    `^${LEAD}(?:ready|prep|prepare|set\\s+up)\\s+(.+?)\\s+${FOR_COOKING}$`,
  ),
  /* "group the ingredients in the linzer cookies", "group the ingredients
   * and steps of X" */
  new RegExp(`^${LEAD}group\\s+${LISTS}\\s+(?:in|of|for|on)\\s+(.+)$`),
  /* "group the pernil's ingredients" */
  new RegExp(`^${LEAD}group\\s+(.+?)'s?\\s+${LISTS}$`),
  /* "split the linzer cookies into parts" */
  new RegExp(
    `^${LEAD}(?:split|break|divide)\\s+(.+?)\\s+(?:up\\s+)?into\\s+(?:its\\s+|their\\s+)?(?:parts|sections|components)$`,
  ),
  /* "add groups to the linzer cookies" */
  new RegExp(
    `^${LEAD}add\\s+(?:ingredient\\s+|step\\s+)?groups\\s+to\\s+(.+)$`,
  ),
];

/** What may close an ask: a reason ("so I can cook it tonight"), "please". */
const CLOSE =
  /(?:[\s,;]+(?:so|because|since|before)\b.*)?[\s,]*(?:please|thanks|thank you)?[\s.!?]*$/;

/**
 * Words that make the named thing no recipe: a plan, a menu, a list, a
 * week, or recipes to find ("me 3 recipes", "some dinners").
 */
const NOT_A_RECIPE =
  /\b(?:plans?|menus?|lists?|weeks?|pantry|inventory|homepage|recipes|dishes|dinners|lunches|breakfasts|meals|ideas|options)\b|^(?:me|us|some|a few|\d+)\b/;

/** The recipes' words, cleaned: no "recipe" after them, no quotes. */
function cleanDishes(words: string): string {
  return words
    .replace(/^["“”']+|["“”']+$/g, "")
    .replace(/\s+recipes?$/, "")
    .replace(/^(?:both|all\s+of|each\s+of)\s+/, "")
    .trim();
}

/**
 * The recipes a ready ask names (65i2), or `undefined` when the ask is not
 * one: the whole ask is the ready ask, its verb first.
 */
export function readyAsk(prompt: string): ReadyAsk | undefined {
  const words = plainAsk(prompt).replace(CLOSE, "");
  for (const shape of SHAPES) {
    const match = shape.exec(words);
    if (!match) continue;
    const dishes = cleanDishes(match[1]);
    if (
      !dishes ||
      /^(?:it|this|that|them|these|those|this one)$/.test(dishes) ||
      /* A plan, a menu or a list is no recipe (65i2 review): "split my
       * Christmas menu into parts" is the plan's, "group the shopping
       * list's ingredients" the list's. */
      NOT_A_RECIPE.test(dishes)
    ) {
      return undefined;
    }
    return { dishes };
  }
  return undefined;
}
