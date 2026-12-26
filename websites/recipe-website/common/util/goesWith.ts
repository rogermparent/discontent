/**
 * "What goes with this" under a main dish (docs/goes-with.md): a side, a
 * vegetable and a drink from the same book, each with why it was picked.
 *
 * A reason is only ever something the book says: the two are cooked together
 * on a plan, share a cuisine or a holiday, share an ingredient that can be
 * tasted, or the side leaves the oven free. A dish with no reason is not
 * offered, and a slot with no dish isn't there. No model is asked.
 *
 * Pure, and safe in the browser.
 */
import type { InstructionEntry } from "../controller/types";
import type { TermNode } from "../controller/tagExpansion";
import { formatDurationLong } from "./formatDuration";
import { HOLIDAYS_ROOT } from "./holidays";
import { isStarch } from "./planPool";
import { stepPlainText } from "./stepPlainText";
import {
  seededDraw,
  type SuggestBook,
  type SuggestEntry,
} from "./suggestPicker";

export type GoesWithSlotName = "side" | "vegetable" | "drink";

export interface GoesWithPick {
  slug: string;
  name: string;
  /** "40 min", "zero-proof": what the row says after its slot. */
  detail?: string;
  why: string;
}

/** A slot's picks, best first: Swap goes through them. */
export interface GoesWithSlot {
  slot: GoesWithSlotName;
  picks: GoesWithPick[];
}

/** How many a slot offers, one at a time. */
export const GOES_WITH_PICKS = 6;
/** How many of a slot are looked at closely: their steps are read. */
const SHORTLIST = 14;
/** A side ready in this many minutes is worth saying so. */
const QUICK_MINUTES = 20;

const MAIN_COURSES = ["main", "soup", "pizza", "sandwich"];
const MEATS = ["chicken", "beef", "pork", "turkey", "seafood"];
/** Meat a vegetarian dish's side can hide in its lines. */
const MEAT_LINE =
  /\s(?:bacon|ham|pancetta|prosciutto|sausages?|chorizo|pepperoni|chicken|beef|pork|turkey|lard|gelatine?|anchov(?:y|ies)|(?:fish|oyster|worcestershire) sauce)\s/;
/** Tagged a drink, but something that goes into one. */
const NOT_POURED =
  /\s(?:syrup|mix|concentrate|shrub|bitters|cordial|garnish)\s*$/;

/**
 * Ingredients that carry through a meal, the telling ones first. Never what
 * is in half the book (onion, garlic, butter).
 */
const FLAVORS: readonly [words: string, says: string][] = [
  ["limes?", "Lime is"],
  ["ginger", "Ginger is"],
  ["coconut(?: milk| cream)?", "Coconut is"],
  ["mint", "Mint is"],
  ["basil", "Basil is"],
  ["cilantro", "Cilantro is"],
  ["dill", "Dill is"],
  ["rosemary", "Rosemary is"],
  ["sage", "Sage is"],
  ["tarragon", "Tarragon is"],
  ["fennel", "Fennel is"],
  ["pineapple", "Pineapple is"],
  ["mango(?:es|s)?", "Mango is"],
  ["pomegranate", "Pomegranate is"],
  ["cranberr(?:y|ies)", "Cranberry is"],
  ["cherr(?:y|ies)", "Cherry is"],
  ["peach(?:es)?", "Peach is"],
  ["pears?", "Pear is"],
  ["apples?", "Apple is"],
  ["oranges?", "Orange is"],
  ["grapefruits?", "Grapefruit is"],
  ["maple syrup", "Maple syrup is"],
  ["bourbon", "Bourbon is"],
  ["tequila", "Tequila is"],
  ["miso", "Miso is"],
  ["sesame oil", "Sesame oil is"],
  ["soy sauce", "Soy sauce is"],
  ["feta", "Feta is"],
  ["parmesan", "Parmesan is"],
  ["saffron", "Saffron is"],
  ["smoked paprika", "Smoked paprika is"],
  ["lemons?", "Lemon is"],
];
/** "apple cider vinegar", "orange bell pepper": the word, not the taste. */
const FLAVOR_PATTERNS = FLAVORS.map(([words, says]) => ({
  says,
  pattern: new RegExp(
    `\\s(?:${words})\\s(?!(?:cider )?(?:vinegar|extract|bell|peppers?|ale|beer|soda|seltzer|liqueur|flavou?red|powder|salt|sausages?|tomato(?:es)?)\\s)`,
  ),
}));
/** A line that may not be in the dish at all. */
const MAYBE_LINE = /\s(?:or|optional|optionally|garnish|serving)\s/;

/** What a recipe's steps say about the stove; undefined with no steps. */
export interface StepFacts {
  /** It cooks in the oven. */
  oven: boolean;
  /** Nothing in it says the oven, or anything that could mean it. */
  noOven: boolean;
  /** Nothing in it is heated. */
  cold: boolean;
}

const OVEN = /\boven\b/i;
const NOT_THE_OVEN = /\b(?:dutch|french|toaster|microwave|pizza)[ -]ovens?\b/gi;
const MAYBE_OVEN =
  /\b(?:ovens?|preheat\w*|bak(?:e[ds]?|ing)|roast\w*|broil\w*)\b/i;
const HEAT =
  /\b(?:\w*heat\w*|warm\w*|hot|boil\w*|simmer\w*|saut\w*|fr(?:y|ie[ds]|ying)|sear\w*|brown(?:ed|ing)?|skillet|saucepan|stockpot|pots?|pans?|stove\w*|burner|grill\w*|toast\w*|microwave\w*|cook\w*|steam\w*|blanch\w*|melt\w*|char\w*|smok\w*)\b/i;

export function readStepFacts(
  instructions: readonly InstructionEntry[] | undefined,
  cookTime?: number,
): StepFacts | undefined {
  const text = (instructions ?? [])
    .flatMap((entry) =>
      "instructions" in entry
        ? (entry.instructions ?? []).map((step) => step.text)
        : [entry.text],
    )
    .map((step) => stepPlainText(step))
    .filter(Boolean)
    .join("\n");
  if (!text) return undefined;
  const noOven = !MAYBE_OVEN.test(text);
  return {
    oven: OVEN.test(text.replace(NOT_THE_OVEN, " ")),
    noOven,
    cold: noOven && !cookTime && !HEAT.test(text),
  };
}

/** Is this what the section is for: a main dish, or a meal by itself? */
export function isMainDish(entry: SuggestEntry): boolean {
  return (
    entry.dish &&
    MAIN_COURSES.some((course) => entry.tags.has(course)) &&
    (entry.tags.has("main") || !entry.tags.has("side")) &&
    !entry.tags.has("dessert")
  );
}

/** The slot a recipe could fill beside a main. */
export function slotOf(entry: SuggestEntry): GoesWithSlotName | undefined {
  const { tags, kinds, recipe } = entry;
  if (!entry.food) {
    return NOT_POURED.test(entry.name) ? undefined : "drink";
  }
  if (
    !entry.dish ||
    tags.has("dessert") ||
    MAIN_COURSES.some((course) => tags.has(course))
  ) {
    return undefined;
  }
  if (!tags.has("side") && !tags.has("salad")) return undefined;
  /* A chicken salad is lunch, not what goes beside the roast. */
  if (!tags.has("side") && MEATS.some((meat) => kinds.includes(meat))) {
    return undefined;
  }
  if (isStarch(recipe.name, recipe.tags)) return "side";
  return ["vegetables", "greens", "salad"].some((kind) => kinds.includes(kind))
    ? "vegetable"
    : "side";
}

/** A main that is its own starch wants no rice beside it. */
const isStarchyMain = ({ recipe, tags }: SuggestEntry) =>
  isStarch(recipe.name, recipe.tags) || tags.has("pizza");

/** The nearest term under `root` both recipes carry. */
function sharedUnder(
  root: string,
  terms: ReadonlyMap<string, TermNode>,
  a: SuggestEntry,
  b: SuggestEntry,
): string | undefined {
  let best: { label: string; depth: number } | undefined;
  for (const slug of a.tags) {
    if (slug === root || !b.tags.has(slug)) continue;
    const seen = new Set<string>();
    let depth = 0;
    let at = terms.get(slug)?.parent;
    while (at && at !== root && !seen.has(at)) {
      seen.add(at);
      depth += 1;
      at = terms.get(at)?.parent;
    }
    if (at !== root) continue;
    if (!best || depth > best.depth) {
      best = { label: terms.get(slug)!.label, depth };
    }
  }
  return best?.label;
}

/** Which of `FLAVORS` a recipe surely has. */
function flavorsOf(entry: SuggestEntry): Set<string> {
  const lines = entry.lines
    .split("\n")
    .filter((line) => !MAYBE_LINE.test(line));
  return new Set(
    FLAVOR_PATTERNS.flatMap(({ says, pattern }) =>
      lines.some((line) => pattern.test(line)) ? [says] : [],
    ),
  );
}

const NUMBERS = ["", "one", "two", "three", "four", "five", "six", "seven"];

function planReason(count: number, yours: boolean): string {
  const number = NUMBERS[count] ?? String(count);
  if (yours) return `On ${number} of your plans with this`;
  return count === 1 ? "On a plan with this" : `On ${number} plans with this`;
}

interface Candidate {
  entry: SuggestEntry;
  score: number;
  why?: string;
}

export interface GoesWithShortlist {
  slot: GoesWithSlotName;
  candidates: Candidate[];
}

/**
 * The likeliest for each slot, before anyone's steps are read. `plans` is on
 * how many plans each recipe is eaten at the same meal as this one.
 */
export function goesWithShortlist(
  book: SuggestBook,
  slug: string,
  {
    terms = [],
    plans = new Map(),
    leaveOut = new Set(),
    yours = false,
  }: {
    terms?: readonly TermNode[];
    plans?: ReadonlyMap<string, number>;
    /** Already part of the dish: a recipe one of its lines links to. */
    leaveOut?: ReadonlySet<string>;
    /** The reader's own plans: "your plans". */
    yours?: boolean;
  } = {},
): GoesWithShortlist[] {
  const main = book.find(({ recipe }) => recipe.slug === slug);
  if (!main || !isMainDish(main)) return [];
  const bySlug = new Map(terms.map((term) => [term.slug, term]));
  const flavors = flavorsOf(main);
  const vegetarian = main.tags.has("vegetarian") || main.tags.has("vegan");
  const slots = new Map<GoesWithSlotName, Candidate[]>();

  for (const entry of book) {
    const { recipe } = entry;
    if (recipe.slug === slug || leaveOut.has(recipe.slug)) continue;
    const slot = slotOf(entry);
    if (!slot || (slot === "side" && isStarchyMain(main))) continue;
    if (
      vegetarian &&
      slot !== "drink" &&
      (MEATS.some((meat) => entry.kinds.includes(meat)) ||
        MEAT_LINE.test(entry.lines))
    ) {
      continue;
    }
    /* The strongest reason is the one said; every one counts. */
    const reasons: [weight: number, why: string][] = [];
    const together = plans.get(recipe.slug) ?? 0;
    if (together > 0)
      reasons.push([10 + together, planReason(together, yours)]);
    const cuisine = sharedUnder("cuisine", bySlug, main, entry);
    if (cuisine) reasons.push([3, `Both are ${cuisine}`]);
    if (flavors.size > 0) {
      const has = flavorsOf(entry);
      const shared = FLAVORS.find(
        ([, says]) => flavors.has(says) && has.has(says),
      )?.[1];
      if (shared) {
        reasons.push([shared === "Lemon is" ? 1 : 2, `${shared} in both`]);
      }
    }
    const holiday = sharedUnder(HOLIDAYS_ROOT, bySlug, main, entry);
    if (holiday) reasons.push([1.5, `Also for ${holiday}`]);
    if (slot !== "drink" && entry.minutes && entry.minutes <= QUICK_MINUTES) {
      reasons.push([
        0.4,
        `Ready in ${entry.minutes} minute${entry.minutes === 1 ? "" : "s"}`,
      ]);
    }
    if (slot === "drink" && reasons.length === 0) continue;
    reasons.sort(([a], [b]) => b - a);
    const candidates = slots.get(slot) ?? [];
    candidates.push({
      entry,
      /* The draw only orders equals, and never the same way for two mains. */
      score:
        reasons.reduce((sum, [weight]) => sum + weight, 0) +
        seededDraw(0, `${slug}:${recipe.slug}`) * 0.9,
      ...(reasons[0] ? { why: reasons[0][1] } : {}),
    });
    slots.set(slot, candidates);
  }

  return (["side", "vegetable", "drink"] as const).flatMap((slot) => {
    const candidates = slots.get(slot);
    if (!candidates) return [];
    candidates.sort((a, b) => b.score - a.score);
    return [{ slot, candidates: candidates.slice(0, SHORTLIST) }];
  });
}

function detailOf(
  slot: GoesWithSlotName,
  { tags, minutes }: SuggestEntry,
): string | undefined {
  if (slot === "drink" && tags.has("zero-proof")) return "zero-proof";
  return minutes ? formatDurationLong(minutes) : undefined;
}

/** What is offered, once the shortlist's steps are read. */
export function goesWithPicks(
  shortlist: readonly GoesWithShortlist[],
  main: StepFacts | undefined,
  factsOf: (slug: string) => StepFacts | undefined,
): GoesWithSlot[] {
  return shortlist.flatMap(({ slot, candidates }) => {
    const picks = candidates
      .map(({ entry, score, why }) => {
        const facts =
          slot !== "drink" && main?.oven
            ? factsOf(entry.recipe.slug)
            : undefined;
        const oven = facts?.cold
          ? "Cold, and needs no oven"
          : facts?.noOven
            ? "Needs no oven"
            : undefined;
        /* Being quick is a weaker reason than leaving the oven free. */
        const said = oven && (!why || why.startsWith("Ready in")) ? oven : why;
        return { entry, score: score + (oven ? 1 : 0), why: said };
      })
      .filter((each): each is typeof each & { why: string } => !!each.why)
      .sort((a, b) => b.score - a.score)
      .slice(0, GOES_WITH_PICKS)
      .map(({ entry, why }) => {
        const detail = detailOf(slot, entry);
        return {
          slug: entry.recipe.slug,
          name: entry.recipe.name,
          ...(detail ? { detail } : {}),
          why,
        };
      });
    return picks.length > 0 ? [{ slot, picks }] : [];
  });
}
