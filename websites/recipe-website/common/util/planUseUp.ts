/**
 * "Use up what's on hand" (R15): the foods a plan should use before they go
 * off, read from an ask's words, and which recipes use them.
 *
 * - **The words** (`findUseUp`): "use up the spinach and half a cabbage",
 *   "finish off the yogurt", "from what I have", "around what's in the
 *   fridge". Foods named are each their own wish ("use up spinach"); the
 *   shelf as a whole is one ("use up what's on hand"). Leftovers of a cook
 *   ("use up the leftovers") are the planner's own business, not this.
 * - **What on the shelf counts** (`shelfFoods`): what goes off first
 *   (produce, meat and fish, dairy, bread), then what is in the freezer and
 *   the tins, beans, pasta and grains a dinner is built on. Never a staple, a
 *   spice, a condiment or a bottle: no one plans a week round the soy sauce.
 * - **Which recipes use a food** (`foodUsers`): `/make`'s own test of a line
 *   (`satisfies`), and a cut of a named meat ("chicken" is in "chicken
 *   thighs").
 *
 * The planner takes each food as a kind-of-dish quota of one (`planDays.ts`),
 * so a dish that uses two of them is worth two.
 *
 * Pure, and safe in the browser.
 */
import { aisleFor } from "./aisles";
import { fold } from "./fold";
import { toName, type Requirement } from "./ingredientNames";
import {
  assumedStaples,
  parseInventoryItem,
  prepareRecipe,
  satisfies,
  type InventoryItem,
  type MakeRecipe,
} from "./makeable";
import type { PlanKindWish } from "./planDays";

/** What a use-up wish asks for: the shelf, or a food by name. */
export type UseUpRead = { onHand: true } | { food: string };

/** The chip for the whole shelf. */
export const USE_UP_ON_HAND = "use up what's on hand";

/** At most this many foods of the shelf are planned around. */
export const SHELF_FOODS_MAX = 15;
/** At most this many foods an ask names. */
export const NAMED_FOODS_MAX = 6;

const PLACE =
  "(?:fridge|freezer|pantry|kitchen|cupboards?|house|larder|shelf|shelves)";
const HAVE =
  "(?:(?:i|we)(?:'ve)?(?:\\s+already)?(?:\\s+(?:have got|have|got))(?!\\s+to\\b))";
const TAIL = `(?:\\s+(?:already|on hand|at home|left|around|in (?:the|my|our) ${PLACE}(?: and (?:the |my |our )?${PLACE})?))*`;
/** "what's on hand", "whatever we've got left", "the food in my fridge". */
const SHELF = [
  `what(?:ever)?(?:'s|\\s+is)?(?:\\s+already)?\\s+(?:on hand|left|at home|in (?:the|my|our) ${PLACE}(?: and (?:the |my |our )?${PLACE})?)${TAIL}`,
  `what(?:ever)?\\s+${HAVE}${TAIL}`,
  `(?:everything|(?:the\\s+|some of the\\s+)?(?:food|foods|stuff|things|ingredients))\\s+(?:that\\s+)?(?:(?:is|are|'s)\\s+)?(?:${HAVE}|on hand|at home|in (?:the|my|our) ${PLACE})${TAIL}`,
].join("|");
const SHELF_PLACE = `(?:the|my|our)\\s+${PLACE}(?:\\s+and\\s+(?:the |my |our )?${PLACE})?`;

const UP =
  "(?:to\\s+)?(?:us(?:e|es|ing)\\s+up|finish(?:es|ing)?\\s+(?:off|up)|get(?:s|ting)?\\s+through|work(?:s|ing)?\\s+through|clear(?:s|ing)?\\s+out)";
const OF =
  "(?:us(?:e|es|ing)|with|from|out of|around|based (?:on|around)|mak(?:e|es|ing) (?:the most|use) of)";
const SOME = "(?:(?:only|just|mostly|mainly|as much of|some of|more of)\\s+)?";

const SHELF_ASK = new RegExp(
  `\\b(?:${UP}\\s+${SOME}(?:${SHELF}|${SHELF_PLACE})|${OF}\\s+${SOME}(?:${SHELF}|(?:my|our)\\s+${PLACE}))(?![a-z'])`,
  "i",
);
const FOOD_ASK = new RegExp(`\\b${UP}\\s+`, "i");

/** A food's leading words: "the", "half a bag of", "2 cans of". */
const LEAD =
  /^(?:(?:the|my|our|some|that|those|these|this|a|an|all|all of|both|last|last of|rest of|remaining|leftover|half|half of|couple of|few|\d+(?:[./]\d+)?|one|two|three|four)\s+|(?:bag|bunch|head|can|jar|tub|carton|bottle|pack|packet|package|box|block|container|piece|bit|pound|lb|lbs|pounds|cup|cups|bags|cans|jars|heads|bunches)s?\s+of\s+)+/i;
/** Where a food's own words end ("the spinach before it goes off"). */
const TRAIL =
  /\s+(?:before|that|which|in|on|for|from|over|by|this|next|tonight|tomorrow|soon|first|too|as well|also|please|left|we|i|while|because|since|with|at|during)\b.*$/i;
/** Words no food has: another wish, or the plan's own. */
const NOT_FOOD =
  /\b(?:plans?|dinners?|lunch(?:es)?|breakfasts?|snacks?|suppers?|meals?|weeks?|days?|nights?|people|persons?|calories|kcal|protein|carbs?|sodium|fiber|no|not|skip|make|give|find|cook|put|add|keep|it|them|everything|lots|more|high|low|vegetarian|vegan|quick|easy|leftovers?|recipes?|dish(?:es)?|servings?|shopping|list|budget|each|every|once|twice|times)\b/i;

/** A food's name, or nothing when the words are no food. */
export function foodNamed(piece: string): string | undefined {
  const name = piece
    .trim()
    .replace(TRAIL, "")
    .replace(LEAD, "")
    .replace(/^[^a-z]+|[^a-z]+$/gi, "")
    .toLowerCase();
  if (!name || NOT_FOOD.test(name)) return undefined;
  if (name.split(/\s+/).length > 4) return undefined;
  return name;
}

/** Whether the words are the shelf as a whole. */
const WHOLE_SHELF = new RegExp(`^${SOME}(?:${SHELF}|${SHELF_PLACE})$`, "i");

/**
 * What an ask says to use up, and where its words are, so the rest of the
 * read never takes "the chicken" for a dish or "use up" for another wish.
 * `stops`: whether a piece is some other wish ("and fish twice").
 */
export function findUseUp(
  ask: string,
  stops: (piece: string) => boolean = () => false,
): { onHand: boolean; foods: string[]; rest: string } | undefined {
  /* Length for length, so what is found is cut from the ask itself. */
  const text = ask.replace(/[’‘]/g, "'");
  let onHand = false;
  let rest = text;
  const foods: string[] = [];
  const cut = (from: number, to: number) => {
    rest = `${rest.slice(0, from).replace(/[\s,]*(?:\b(?:and|that|which|to)\s*)?$/i, "")} ${rest.slice(to)}`;
  };
  for (let round = 0; round < 3; round += 1) {
    const shelf = SHELF_ASK.exec(rest);
    const named = FOOD_ASK.exec(rest);
    if (shelf && (!named || shelf.index <= named.index)) {
      onHand = true;
      cut(shelf.index, shelf.index + shelf[0].length);
      continue;
    }
    if (!named) break;
    const start = named.index + named[0].length;
    let end = start;
    let at = start;
    const list =
      /^(\s*(?:,\s*(?:and\s+)?|\band\s+|&\s*|\bplus\s+)?)((?:(?!\s+(?:and|plus)\s|,\s|[.;:!?\n&]).)+)/i;
    let first = true;
    while (at < rest.length) {
      const match = list.exec(rest.slice(at));
      if (!match) break;
      const piece = match[2];
      if (!first && !match[1].trim()) break;
      if (!first && stops(piece.trim().replace(TRAIL, ""))) break;
      const from = at + match[1].length;
      if (WHOLE_SHELF.test(piece.trim())) {
        onHand = true;
        end = from + piece.length;
      } else {
        const food = foodNamed(piece);
        if (!food) break;
        if (foods.length < NAMED_FOODS_MAX && !foods.includes(food)) {
          foods.push(food);
        }
        /* Only the food's own words: "for 2" and "this week" stay. */
        end = from + piece.replace(TRAIL, "").length;
      }
      at = from + piece.length;
      first = false;
    }
    if (end === start) break;
    cut(named.index, end);
  }
  if (!onHand && foods.length === 0) return undefined;
  return { onHand, foods, rest: rest.replace(/\s{2,}/g, " ").trim() };
}

/** A wish's words as a use-up wish, when they are one and nothing else. */
export function readUseUp(text: string): UseUpRead | undefined {
  const found = findUseUp(text);
  if (!found) return undefined;
  if (found.rest.replace(/[\s.,!?]|\b(?:please|and|too|also)\b/gi, "")) {
    return undefined;
  }
  if (found.onHand) return { onHand: true };
  return found.foods.length === 1 ? { food: found.foods[0] } : undefined;
}

/** The chips for what an ask says to use up. */
export function wishesToUseUp(found: {
  onHand: boolean;
  foods: readonly string[];
}): string[] {
  return [
    ...found.foods.map((food) => `use up ${food}`),
    ...(found.onHand ? [USE_UP_ON_HAND] : []),
  ];
}

/** Whether two foods are one, for a dish or a wish that says it again. */
export function sameFood(a: string, b: string): boolean {
  const key = (text: string) => toName(text).words.join(" ");
  return key(a) !== "" && key(a) === key(b);
}

/* ------------------------------------------------------------------ */
/* The shelf                                                            */
/* ------------------------------------------------------------------ */

/** What a dinner is built on, from the pantry shelf. */
const BUILT_ON =
  /\b(?:beans?|lentils?|chickpeas?|garbanzos?|peas|pasta|spaghetti|macaroni|penne|noodles?|orzo|lasagna|gnocchi|rice|quinoa|couscous|farro|barley|bulgur|polenta|grits|oats|tuna|salmon|sardines?|tomato(?:es)?|corn|hominy|pumpkin|coconut milk|artichokes?|tofu)\b/;
/** Made from one of them, and no dinner. */
const NOT_BUILT_ON =
  /\b(?:vinegar|sauce|paste|flour|syrup|noodle soup|oil|powder|starch|cornstarch|cornmeal|jelly|ketchup|wine)\b/;

/** One food a plan is asked to use. */
export interface UseUpFood {
  /** As the shelf or the ask writes it. */
  name: string;
  /** Goes off soon (1), or keeps (`KEEPS_WEIGHT`). */
  weight: number;
}

/** What a food that keeps is worth beside one that goes off. */
export const KEEPS_WEIGHT = 0.4;

/**
 * The foods of the shelf worth planning around, what goes off first, at most
 * `SHELF_FOODS_MAX`; `alwaysHave` are the editor's own staples.
 */
export function shelfFoods(
  items: readonly string[],
  alwaysHave: readonly string[] = [],
): UseUpFood[] {
  const staples = assumedStaples([...alwaysHave], true).map(parseInventoryItem);
  const isStaple = (item: InventoryItem) =>
    staples.some((staple) =>
      staple.names.some((name) =>
        item.names.some(
          (each) => each.words.join(" ") === name.words.join(" "),
        ),
      ),
    );
  const foods = items.flatMap((name): UseUpFood[] => {
    const item = parseInventoryItem(name);
    if (isStaple(item)) return [];
    const words = fold(name);
    const aisle = aisleFor(name);
    if (
      aisle === "produce" ||
      aisle === "meat-fish" ||
      aisle === "dairy-eggs" ||
      aisle === "bakery"
    ) {
      return [{ name, weight: 1 }];
    }
    if (aisle === "frozen") return [{ name, weight: KEEPS_WEIGHT }];
    /* A pattern ("any bean") is what a dinner is built on, if its words are. */
    return BUILT_ON.test(words) && !NOT_BUILT_ON.test(words)
      ? [{ name, weight: KEEPS_WEIGHT }]
      : [];
  });
  return foods
    .map((food, index) => ({ food, index }))
    .sort((a, b) => b.food.weight - a.food.weight || a.index - b.index)
    .slice(0, SHELF_FOODS_MAX)
    .map(({ food }) => food);
}

/* ------------------------------------------------------------------ */
/* Which recipes use a food                                             */
/* ------------------------------------------------------------------ */

/** What a named meat or vegetable is sold as: "chicken" is in each. */
const CUTS = new Set(
  "breast thigh drumstick wing leg tenderloin tender shoulder loin chop rib belly roast steak fillet cutlet mince meat leaf floret stalk sprig heart crown wedge half piece".split(
    " ",
  ),
);

function usesFood(item: InventoryItem, requirement: Requirement): boolean {
  if (satisfies(item, requirement)) return true;
  return requirement.alternatives.some((line) =>
    item.names.some(
      (name) =>
        name.na === line.na &&
        line.words.length > name.words.length &&
        name.words.every((word, index) => line.words[index] === word) &&
        line.words
          .slice(name.words.length)
          .every(
            (word) =>
              CUTS.has(word) || word === "boneless" || word === "skinless",
          ),
    ),
  );
}

/** For each recipe, the foods its lines use (never an optional line). */
export function foodUsers(
  recipes: readonly MakeRecipe[],
  foods: readonly string[],
): Map<string, string[]> {
  const items = foods.map((name) => ({ name, item: parseInventoryItem(name) }));
  const out = new Map<string, string[]>();
  if (items.length === 0) return out;
  for (const recipe of recipes) {
    if (!recipe.ingredients?.length) continue;
    const requirements = prepareRecipe(recipe).requirements.filter(
      (requirement) => !requirement.optional,
    );
    const used = items
      .filter(({ item }) =>
        requirements.some((requirement) => usesFood(item, requirement)),
      )
      .map(({ name }) => name);
    if (used.length > 0) out.set(recipe.slug, used);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* For the planner                                                      */
/* ------------------------------------------------------------------ */

/** The kind a pool dish carries for a food (`PoolDish.kinds`). */
export const foodKind = (name: string) => `use:${name.toLowerCase()}`;

/** A food as the planner takes it: at least one dish that uses it. */
export function foodWish(
  food: UseUpFood,
  wish: { id: string; kind: "must" | "nice" },
): PlanKindWish {
  return {
    id: `${wish.id}:${foodKind(food.name)}`,
    text: food.name,
    label: food.name,
    kinds: [foodKind(food.name)],
    count: 1,
    part: "any",
    food: { wish: wish.id, weight: food.weight },
    ...(wish.kind === "nice" ? { kind: "nice" as const } : {}),
  };
}

/** What the plan uses up, for its answer and its card. */
export interface PlanUseUp {
  /** The foods used, each with the dishes that do. */
  used: {
    food: string;
    dishes: { slug: string; name: string; where: string }[];
  }[];
  /** Those nothing in the plan uses; `none`: no recipe of yours does. */
  unused: { food: string; none?: true }[];
}

/** "Nothing uses the yogurt, and none of your recipes here does". */
export function unusedWords(useUp: PlanUseUp): string | undefined {
  if (useUp.unused.length === 0) return undefined;
  const none = useUp.unused.filter((each) => each.none);
  const rest = useUp.unused.filter((each) => !each.none);
  const list = (items: readonly { food: string }[]) =>
    items.map((each) => each.food).join(", ");
  return [
    ...(rest.length > 0 ? [`Not used: ${list(rest)}.`] : []),
    ...(none.length > 0
      ? [`No recipe of yours that fits these meals uses ${list(none)}.`]
      : []),
  ].join(" ");
}
