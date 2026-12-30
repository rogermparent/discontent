/**
 * Which recipes are versions of one dish, whatever each is called: the set a
 * comparison starts from, and why each is in it.
 *
 * Three ways, all in code, over the search index's rows (no recipe is opened):
 *
 * - **by name**: every word that was asked for is in its name;
 * - **by another name**: one of the dish's other names is ("caramel slice" for
 *   millionaire shortbread). The names come from the caller, which may ask a
 *   model for them;
 * - **by what it's made of**: nearly the ingredients of the ones found by name,
 *   the rare ones counting most. Butter and flour say little; condensed milk
 *   says a lot.
 *
 * The first is sure. The others are offered to be looked at (`sure: false`),
 * by a model or by the person: a cheesecake bar has the same ingredients too.
 */
import { nameWords } from "./closeRecipeName";
import { kindOf } from "./compareRecipes";
import { fold } from "./fold";
import { listWords } from "@discontent/cms/compare/words";
import { nameKey, parseIngredientList } from "./ingredientNames";

export interface FindRow {
  slug: string;
  name: string;
  ingredients?: readonly string[];
  tags?: readonly string[];
}

export type WhyFound =
  /** Its name says what was asked for. */
  | { how: "name" }
  /** Asked for by its own name, or picked by hand. */
  | { how: "picked" }
  /** `name` is another name for the dish. */
  | { how: "other-name"; name: string }
  | { how: "tag"; tag: string }
  /** Made of the same things: the most telling of them. */
  | { how: "alike"; shares: string[] };

export interface FoundRecipe {
  slug: string;
  name: string;
  why: WhyFound;
  /** Ticked without anyone looking: only what its own name says. */
  sure: boolean;
}

/** A name's words, "Millionaire's" and "Millionaires" as "millionaire". */
export const dishWordsOf = (name: string): string[] =>
  nameWords(name.replace(/['’]s\b/g, ""));

// --- what was asked ----------------------------------------------------------

const ASKS_TO_COMPARE =
  /^(?:(?:please|can you|could you|i(?:'d| would) like (?:you )?to|i want (?:you )?to|help me|let'?s)\s+)*(?:compar(?:e|ing)|line up|set side by side|contrast)\s+|^(?:what(?:'s| is| are)|tell me|show me|highlight|explain)\s+(?:the\s+)?(?:main\s+)?differences?\s+(?:between|among|in|of)\s+|^how (?:do|are)\s+/i;

/** What follows the dish: what to do with it, or that they have it. */
const AFTER =
  /[\s,]+(?:(?:and|then)\s+)?(?:(?:highlight(?:ing)?|show(?:ing)?|tell(?:ing)?|explain(?:ing)?|say(?:ing)?|point(?:ing)? out|list(?:ing)?)\b.*|(?:side by side|with each other|to each other|against each other|together)|(?:that\s+)?(?:i|we)(?:'ve| have)(?: got| saved)?|(?:in|from) my (?:recipes|book|collection|site)|differ(?:ent)?(?: from each other)?|(?:in )?my (?:own )?(?:recipes|collection))$/i;

const BEFORE =
  /^(?:(?:all|each|every(?: one)?|both|any|some|of|the|my|our|your|these|those|different|various|versions?|kinds?|types?|recipes?(?= (?:for|of|with|tagged)\b)|for|of|\d+|two|three|four|five|six)\s+)+/i;

export interface CompareAsk {
  /** The dish: "millionaire shortbread". */
  subject: string;
  /** Recipes asked for one by one: "the pernil", "the pulled pork". */
  named: string[];
}

/** An ask to compare, read in code: the dish, or the recipes it names. */
export function compareAsk(prompt: string): CompareAsk {
  let text = prompt
    .replace(/[“”"]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.?!\s]+$/, "")
    .replace(ASKS_TO_COMPARE, "");
  for (let again = true; again;) {
    const shorter = text.replace(AFTER, "").trim();
    again = shorter !== text && shorter !== "";
    if (again) text = shorter;
  }
  text = text.replace(BEFORE, "").trim();
  const named = text
    .split(
      /\s*(?:,|\bvs\.?|\bversus\b|\bagainst\b|\band\b|\bwith\b|\bto\b|&)\s+/i,
    )
    .map((part) =>
      part
        .replace(BEFORE, "")
        .replace(/\s+recipes?$/i, "")
        .trim(),
    )
    .filter(Boolean);
  const subject = text
    .replace(/(?:^|\s+)recipes?$/i, "")
    .replace(/^tagged\s+/i, "")
    .trim();
  return { subject, named: named.length > 1 ? named : [] };
}

// --- made of the same things -------------------------------------------------

/** Lines everyone has say nothing of which dish it is. */
const STAPLES = new Set(["salt", "water", "black pepper", "pepper", "ice"]);

function foodsOf(row: FindRow): Set<string> {
  const lines = [...(row.ingredients ?? [])];
  return new Set(
    parseIngredientList(lines)
      .flatMap(({ alternatives }) =>
        alternatives[0] ? [kindOf(nameKey(alternatives[0]))] : [],
      )
      .filter((food) => food && !STAPLES.has(food)),
  );
}

/** At least this much of two lists, by what they say, is the same. */
const ALIKE = 0.62;
/** The most offered for what they're made of. */
export const ALIKE_MAX = 10;
/** The things a reason names. */
const SHARES_SAID = 4;

interface Foods {
  row: FindRow;
  foods: Set<string>;
}

/** Recipes made much like one of `like`, the closest first. */
export function madeAlike(
  rows: readonly FindRow[],
  like: readonly FindRow[],
): { row: FindRow; score: number; shares: string[] }[] {
  if (like.length === 0) return [];
  const all: Foods[] = rows.map((row) => ({ row, foods: foodsOf(row) }));
  const having = new Map<string, number>();
  for (const { foods } of all) {
    for (const food of foods) having.set(food, (having.get(food) ?? 0) + 1);
  }
  const says = (food: string) =>
    Math.log((rows.length + 1) / (having.get(food) ?? 1)) + 0.1;
  const weight = (foods: Iterable<string>) =>
    [...foods].reduce((sum, food) => sum + says(food), 0);
  const slugs = new Set(like.map(({ slug }) => slug));
  const seeds = all.filter(({ row }) => slugs.has(row.slug));
  return all
    .filter(({ row, foods }) => !slugs.has(row.slug) && foods.size > 1)
    .flatMap(({ row, foods }) => {
      let best = { score: 0, shares: [] as string[] };
      for (const seed of seeds) {
        const shares = [...foods].filter((food) => seed.foods.has(food));
        if (shares.length < 3) continue;
        const score =
          (2 * weight(shares)) / (weight(foods) + weight(seed.foods));
        if (score > best.score) best = { score, shares };
      }
      return best.score >= ALIKE
        ? [
            {
              row,
              score: best.score,
              shares: best.shares
                .sort((a, b) => says(b) - says(a))
                .slice(0, SHARES_SAID),
            },
          ]
        : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, ALIKE_MAX);
}

// --- the set -----------------------------------------------------------------

const hasAll = (words: readonly string[], name: string) => {
  const own = new Set(dishWordsOf(name));
  return words.length > 0 && words.every((word) => own.has(word));
};

/** Words that say its shape, not the dish: "bars" alone names nothing. */
const SHAPES = new Set([
  "bar",
  "bite",
  "cake",
  "cookie",
  "dessert",
  "slice",
  "square",
  "treat",
]);

/** Another name for the dish that says enough to go by. */
export const usableName = (name: string): boolean =>
  dishWordsOf(name).some((word) => !SHAPES.has(word));

/** Whether a word is rare enough in the names to be the dish's own. */
const RARE = 6;

/** The versions of `subject` among `rows`, those its name says first. */
export function findVersions(
  rows: readonly FindRow[],
  subject: string,
  otherNames: readonly string[] = [],
): FoundRecipe[] {
  const wanted = dishWordsOf(subject);
  if (wanted.length === 0) return [];
  const found = new Map<string, FoundRecipe>();
  const add = (row: FindRow, why: WhyFound, sure: boolean) => {
    if (!found.has(row.slug)) {
      found.set(row.slug, { slug: row.slug, name: row.name, why, sure });
    }
  };
  for (const row of rows) {
    if (hasAll(wanted, row.name)) add(row, { how: "name" }, true);
  }
  const tag = fold(subject).replace(/[^a-z0-9]+/g, "-");
  for (const row of rows) {
    const own = row.tags?.find(
      (each) => each === tag || each === `${tag}s` || `${each}s` === tag,
    );
    if (own) add(row, { how: "tag", tag: own }, true);
  }
  for (const name of otherNames.filter(usableName)) {
    const words = dishWordsOf(name);
    for (const row of rows) {
      if (hasAll(words, row.name)) add(row, { how: "other-name", name }, false);
    }
  }
  /* One rare word of several asked for: "Salted Caramel Millionaire Bars". */
  if (wanted.length > 1) {
    for (const word of wanted.filter((each) => !SHAPES.has(each))) {
      const holders = rows.filter((row) =>
        dishWordsOf(row.name).includes(word),
      );
      if (holders.length > RARE) continue;
      for (const row of holders) {
        add(row, { how: "other-name", name: word }, false);
      }
    }
  }
  const seeds = rows.filter(({ slug }) => found.has(slug));
  for (const { row, shares } of madeAlike(rows, seeds)) {
    add(row, { how: "alike", shares }, false);
  }
  return [...found.values()];
}

/** Why it is in the set, said to the person. */
export function whyWords(why: WhyFound, subject: string): string {
  switch (why.how) {
    case "name":
      return `Its name says “${subject}”.`;
    case "picked":
      return "You picked it.";
    case "tag":
      return `It's tagged “${why.tag}”.`;
    case "other-name":
      return fold(subject).includes(fold(why.name))
        ? `Its name says “${why.name}”.`
        : `“${why.name[0].toUpperCase()}${why.name.slice(1)}” is another name for it.`;
    case "alike":
      return `It's made of the same things: ${listWords(why.shares)}.`;
  }
}
