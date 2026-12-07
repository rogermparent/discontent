/**
 * 62j: two readings of an online ask, pure.
 *
 * **A split count is quotas over the set.** Roger's takoyaki ask (job
 * `01M9742B6FF0CBW2Q9JZHS2N6B`, 2026-12-07): "Find a few varied recipes
 * that use a takoyaki and/or aebleskiver pan. Get some traditional recipes
 * as well as non-standard ones that make the most of the pan. Find at least
 * two standard and two non-standard recipes." The run looked for three ("a
 * few" won), and the read's "at least two traditional recipes" and "at least
 * two non-standard recipes using the pan creatively" were judged on every
 * page, so each traditional pick "missed" the other. Here an ask that splits
 * its count by kind ("at least two standard and two non-standard", "2
 * vegetarian and 1 with chicken", "one sweet, two savory") is read in code
 * as groups (`splitCount`): the total is their sum unless the ask states a
 * larger one, and each group is a quota wish over the set ("2 × standard",
 * `about: "set"` in `wishes.ts`), never a wish each recipe meets.
 *
 * **An equipment ask searches for the pan's uses.** The run searched
 * "takoyaki or aebleskiver pan recipe" as if the pan were a dish, and its
 * "already have" search found panna cotta and pancakes by the prefix "pan".
 * `equipmentOf` reads a subject (or an ask) that is a piece of equipment —
 * "takoyaki or aebleskiver pan", "waffle iron", "milk frother" — into its
 * pans ("takoyaki pan", "aebleskiver pan") and the dishes it is named for
 * (takoyaki; aebleskiver, ebelskiver, pancake puffs), for searches of the
 * dish and of the pan's uses (`equipmentQueries`) and a whole-word "already
 * have" (`yoursQuery`, `wholeWordRows`).
 */
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { fold } from "recipe-website-common/util/fold";
import { askedCount, INTENT_COUNT_MAX } from "./text";

/** One group of a split count: "at least two standard" → 2 × standard. */
export interface SetGroup {
  amount: number;
  /** The ask's words for the kind: "standard", "non-standard", "with chicken". */
  label: string;
  op: "at least" | "is";
}

/** The most groups a split count reads. */
export const SET_GROUPS_MAX = 4;

/** A quota wish's words: "2 × standard" (`readWish` reads it as `set`). */
export function setWishText(group: Pick<SetGroup, "amount" | "label">): string {
  return `${group.amount} × ${group.label}`;
}

/**
 * Text as these readings take it: folded, "æ" as "ae", plain quotes, "and/or"
 * and "/" as "or", "non standard" as "non-standard".
 */
export function setText(text: string): string {
  return fold(text)
    .replace(/æ/g, "ae")
    .replace(/[‘’`]/g, "'")
    .replace(/\band\s*\/\s*or\b/g, " or ")
    .replace(/\s*\/\s*/g, " or ")
    .replace(/\bnon[\s-]+(?=[a-z])/g, "non-");
}

const AMOUNT_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** A token's number from 1 to `INTENT_COUNT_MAX`, else `undefined`. */
function amountOf(token: string | undefined): number | undefined {
  if (!token) return undefined;
  const value = /^\d+$/.test(token) ? Number(token) : AMOUNT_WORDS[token];
  return value !== undefined && value >= 1 && value <= INTENT_COUNT_MAX
    ? value
    : undefined;
}

/** What a part's number counts when it is no kind of recipe: "2 cups", "3 days". */
const UNIT_WORDS = new Set(
  (
    "minute minutes min mins hour hours hr hrs day days week weeks night " +
    "nights people persons person servings serving portions portion cups cup " +
    "tbsp tsp tablespoons tablespoon teaspoons teaspoon oz ounces ounce lb " +
    "lbs pound pounds g grams gram kg ml liters litres calories calorie kcal " +
    "ingredients ingredient steps step meals meal times x of to or more less " +
    "fewer and"
  ).split(" "),
);

/** The noun a part ends with: "two non-standard recipes". */
const RECIPE_NOUN =
  /^(?:recipes?|ones?|dish(?:es)?|kinds?|versions?|options?|picks?)$/;

/** Words that end a part's kind: a relative clause, the person, a reason. */
const PART_STOP = new Set(
  (
    "that which who whom whose i we you they please so because if but " +
    "though although to from for by as than"
  ).split(" "),
);

/** What joins the parts of a split: "and", "plus", "&", a comma. */
const JOINS = new Set(["and", "plus", "&", ","]);

/** A part's lead: "at least", "exactly", "only". */
function leadAt(
  tokens: readonly string[],
  at: number,
): { op: SetGroup["op"]; next: number } {
  if (tokens[at] === "at" && tokens[at + 1] === "least") {
    return { op: "at least", next: at + 2 };
  }
  if (tokens[at] === "exactly" || tokens[at] === "only") {
    return { op: "is", next: at + 1 };
  }
  return { op: "is", next: at };
}

/** Whether a part starts at `at` (its lead, then a number). */
function startsPart(tokens: readonly string[], at: number): boolean {
  return amountOf(tokens[leadAt(tokens, at).next]) !== undefined;
}

/** A part read at `at`: its group and where it ends, or `undefined`. */
function partAt(
  tokens: readonly string[],
  at: number,
): { group: SetGroup; end: number } | undefined {
  const { op, next } = leadAt(tokens, at);
  const amount = amountOf(tokens[next]);
  if (amount === undefined) return undefined;
  const words: string[] = [];
  let index = next + 1;
  for (; index < tokens.length && words.length < 6; index++) {
    const token = tokens[index];
    if (RECIPE_NOUN.test(token)) {
      index += 1;
      break;
    }
    if (token === "," || PART_STOP.has(token)) break;
    if (JOINS.has(token) && startsPart(tokens, index + 1)) break;
    if (amountOf(token) !== undefined) break;
    words.push(token);
  }
  /* "and" ending a kind joins the next part, never the kind. */
  while (words.length > 0 && JOINS.has(words[words.length - 1])) words.pop();
  if (words.length === 0 || UNIT_WORDS.has(words[0])) return undefined;
  if (nameWords(words.join(" ")).length === 0) return undefined;
  return { group: { amount, label: words.join(" "), op }, end: index };
}

/** A split count an ask names, and the ask's words without it. */
export interface SplitCount {
  groups: SetGroup[];
  /** The ask without the split's words, for a total it states (`askedCount`). */
  rest: string;
}

/**
 * The split count an ask names (62j): two or more parts, each a number and
 * a kind, joined by "and", "plus", "&" or a comma — "at least two standard
 * and two non-standard recipes", "2 vegetarian and 1 with chicken", "one
 * sweet, two savory". A part's kind is one to six words, up to a recipe noun
 * ("recipes", "ones"), the next part, a comma, or a word that ends it ("that",
 * "for", "to"); never a unit ("2 cups", "3 days"). `undefined` when the ask
 * names none. The first split found, at most `SET_GROUPS_MAX` groups.
 */
export function splitCount(ask: string): SplitCount | undefined {
  const sentences = setText(ask).split(/[.!?;:\n]+/);
  for (const [index, sentence] of sentences.entries()) {
    const tokens = sentence.replace(/,/g, " , ").match(/[a-z0-9'&-]+|,/g) ?? [];
    for (let at = 0; at < tokens.length; at++) {
      if (!startsPart(tokens, at)) continue;
      const groups: SetGroup[] = [];
      let end = at;
      let start = at;
      let part = partAt(tokens, at);
      while (part && groups.length < SET_GROUPS_MAX) {
        /* "at least two standard and two non-standard": the lead holds for
         * a later part that says none. */
        const said = leadAt(tokens, start).next !== start;
        groups.push(
          groups.length > 0 && !said
            ? { ...part.group, op: groups[0].op }
            : part.group,
        );
        end = part.end;
        let next = end;
        while (JOINS.has(tokens[next] ?? "")) next += 1;
        if (next === end || !startsPart(tokens, next)) break;
        start = next;
        part = partAt(tokens, next);
      }
      if (groups.length >= 2) {
        const rest = [
          ...sentences.slice(0, index),
          [...tokens.slice(0, at), ...tokens.slice(end)].join(" "),
          ...sentences.slice(index + 1),
        ].join(". ");
        return { groups, rest };
      }
    }
  }
  return undefined;
}

/**
 * The count of an ask that splits it (62j): the groups' sum, or a larger
 * total the ask states beside them ("Find 6 recipes: 2 vegetarian and 1 with
 * chicken" is 6; "a few … at least two standard and two non-standard" is 4),
 * at most `INTENT_COUNT_MAX`.
 */
export function splitTotal(split: SplitCount): number {
  const sum = split.groups.reduce((total, group) => total + group.amount, 0);
  const stated = askedCount(split.rest) ?? 0;
  return Math.min(INTENT_COUNT_MAX, Math.max(sum, stated));
}

/* ------------------------------------------------------------------ */
/* Which group a page fits, and what restates a group                   */
/* ------------------------------------------------------------------ */

/** A group's words for the usual version of a dish ("traditional"). */
const STANDARD_WORDS = new Set(
  (
    "standard traditional traditionally classic classics classical authentic " +
    "regular original conventional typical usual plain normal"
  ).split(" "),
);

/** …and for anything else ("non-standard", "creative"). */
const NOVEL_WORDS = new Set(
  (
    "non-standard nonstandard non-traditional nontraditional untraditional " +
    "unconventional non-classic creative creatively unusual inventive novel " +
    "unique different fun other alternative experimental twist twists " +
    "unexpected new"
  ).split(" "),
);

/** A group's style: the usual dish, anything else, or neither. */
export function groupStyle(label: string): "standard" | "novel" | undefined {
  const words = setText(label).match(/[a-z0-9'-]+/g) ?? [];
  if (words.some((word) => NOVEL_WORDS.has(word))) return "novel";
  if (words.some((word) => STANDARD_WORDS.has(word))) return "standard";
  return undefined;
}

/** Words that only frame a wish or a kind: "recipes", "ones that use". */
const RESTATE_FILLER = new Set(
  (
    "recipe recipes one ones dish dishes the a an of and or that which use " +
    "uses using used with make makes making made most at least some few " +
    "more get find good great best kind kinds way ways it its for in on " +
    "two three four five six seven eight nine ten them"
  ).split(" "),
);

/** A text's words as kinds: the style words as their style, plurals off. */
function kindWords(text: string): string[] {
  return (setText(text).match(/[a-z0-9'-]+/g) ?? [])
    .filter((word) => !RESTATE_FILLER.has(word) && !/^\d+$/.test(word))
    .map((word) =>
      NOVEL_WORDS.has(word)
        ? "non-standard"
        : STANDARD_WORDS.has(word)
          ? "standard"
          : word.length > 3 && /[^s]s$/.test(word)
            ? word.slice(0, -1)
            : word,
    );
}

/**
 * Whether a wish the model read restates one of the groups (62j): it shares
 * a kind word with one, the style words read as their style ("traditional
 * takoyaki" restates "standard"; "using the pan creatively", "non-standard").
 * Such a wish is the group's, and is left out of what each recipe meets.
 */
export function restatesGroup(
  text: string,
  groups: readonly Pick<SetGroup, "label">[],
): boolean {
  const own = new Set(kindWords(text));
  return groups.some((group) =>
    kindWords(group.label).some((word) => own.has(word)),
  );
}

/* ------------------------------------------------------------------ */
/* Equipment                                                            */
/* ------------------------------------------------------------------ */

/** The last word of a subject that makes it a piece of equipment. */
const EQUIPMENT_HEADS = new Set(
  (
    "pan pans iron irons maker makers frother frothers cooker cookers fryer " +
    "fryers pot pots griddle griddles skillet skillets mold molds mould " +
    "moulds press presses machine machines smoker smokers wok woks steamer " +
    "steamers dehydrator dehydrators tin tins stone stones torch torches " +
    "popper poppers oven ovens grill grills mandoline mandolines blender " +
    "blenders processor processors mixer mixers siphon siphons spiralizer " +
    "spiralizers"
  ).split(" "),
);

/** Subjects that end in a head word but are a dish: "hot pot", "pot pie". */
const NOT_EQUIPMENT = new Set(["hot pot", "hotpot", "clay pot chicken"]);

/** Words before a head that say what kind of thing, not a dish it makes. */
const NOT_DISH_WORDS = new Set(
  (
    "a an the my our your his her their sheet slow air pressure instant cast " +
    "cast-iron dutch electric milk stand hand immersion food nonstick " +
    "non-stick stovetop stove top mini large small big little round square " +
    "deep shallow enameled ceramic clay copper stainless steel glass " +
    "silicone outdoor indoor countertop toaster convection microwave old new " +
    "cheap good"
  ).split(" "),
);

/** Other names of a dish a pan is named for, as `setText` gives them. */
const DISH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  aebleskiver: ["aebleskiver", "ebelskiver", "ebleskiver", "pancake puffs"],
  takoyaki: ["takoyaki"],
  /* A pie iron's pie is a sandwich toasted shut, never any pie. */
  pie: ["mountain pie", "pudgy pie", "hobo pie", "campfire pie"],
};
for (const name of ["ebelskiver", "ebleskiver", "aebelskiver"]) {
  (DISH_ALIASES as Record<string, readonly string[]>)[name] =
    DISH_ALIASES.aebleskiver;
}

/** A piece of equipment an ask is about (62j). */
export interface Equipment {
  /** "pan". */
  head: string;
  /** Each kind named, with the head: "takoyaki pan", "aebleskiver pan". */
  pans: string[];
  /** The dishes the pans are named for: "takoyaki", "aebleskiver". */
  dishes: string[];
  /** …and their other names, each once: "ebelskiver", "pancake puffs". */
  aliases: string[];
}

/** A head's singular: "pans" → "pan", "presses" → "press". */
function singularHead(word: string): string {
  if (/(?:ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** Equipment named by a phrase that ends in its head, else `undefined`. */
function equipmentIn(phrase: string): Equipment | undefined {
  const words = (setText(phrase).match(/[a-z0-9'-]+/g) ?? []).filter(
    (word) => !/^(?:recipes?|ideas?|uses?)$/.test(word),
  );
  const last = words.at(-1);
  if (!last || !EQUIPMENT_HEADS.has(last)) return undefined;
  if (NOT_EQUIPMENT.has(words.join(" "))) return undefined;
  const before = words.slice(0, -1);
  /* "pancakes in a takoyaki pan" is a dish made in one, not the pan. */
  if (before.some((word) => /^(?:in|with|on|using|for|from|by)$/.test(word))) {
    return undefined;
  }
  const head = singularHead(last);
  const kinds: string[][] = [[]];
  for (const word of before) {
    if (word === "or" || word === "and" || word === ",") {
      if (kinds.at(-1)!.length > 0) kinds.push([]);
      continue;
    }
    kinds.at(-1)!.push(word);
  }
  const named = kinds
    .map((kind) =>
      kind.filter((word) => !/^(?:a|an|the|my|our|your)$/.test(word)),
    )
    .filter((kind) => kind.length > 0 && kind.length <= 3);
  /* A kind word only leads ("cast iron", "mini muffin"): a dish's word then
   * one ("pulled pork slow cooker") is a dish cooked a way, not the pan. */
  const plain = (word: string) =>
    NOT_DISH_WORDS.has(word) || EQUIPMENT_HEADS.has(word);
  if (
    named.some((kind) =>
      kind.some((word, at) => at > 0 && plain(word) && !plain(kind[at - 1])),
    )
  ) {
    return undefined;
  }
  const pans =
    named.length > 0
      ? named.map((kind) => `${kind.join(" ")} ${head}`)
      : [head];
  const dishes = named
    .filter((kind) =>
      kind.some(
        (word) => !NOT_DISH_WORDS.has(word) && !EQUIPMENT_HEADS.has(word),
      ),
    )
    .map((kind) =>
      kind
        .filter(
          (word) => !NOT_DISH_WORDS.has(word) && !EQUIPMENT_HEADS.has(word),
        )
        .join(" "),
    );
  const aliases = [
    ...new Set(dishes.flatMap((dish) => DISH_ALIASES[dish] ?? [dish])),
  ];
  return { head, pans, dishes, aliases };
}

/**
 * Where an ask names its equipment: "use a takoyaki and/or aebleskiver
 * pan", "made in my waffle iron", "with a milk frother", "for my pie iron".
 */
const USES_EQUIPMENT =
  /\b(?:use|uses|using|in|with|for|on)\s+(?:a|an|my|our|the|your)\s+/g;

/**
 * The equipment an ask is about (62j): its subject when that ends in a
 * piece of equipment ("takoyaki or aebleskiver pan", "waffle iron", "milk
 * frother"; never "hot pot" or "pancakes in a takoyaki pan"), else the
 * equipment the ask says the recipes use ("recipes that use a takoyaki
 * pan"). `undefined` when neither names one.
 */
export function equipmentOf(subject: string, ask = ""): Equipment | undefined {
  const own = equipmentIn(subject);
  if (own) return own;
  /* The ask's equipment only when the subject is nothing beside it
   * ("takoyaki" of "a takoyaki pan"): "pulled pork … in the slow cooker"
   * is pulled pork, cooked a way. */
  const subjectWords = nameWords(setText(subject));
  const text = setText(ask);
  for (const match of text.matchAll(USES_EQUIPMENT)) {
    /* The first head word within six words names the equipment. */
    const words = (
      text.slice((match.index ?? 0) + match[0].length).match(/[a-z0-9'-]+/g) ??
      []
    ).slice(0, 6);
    const at = words.findIndex((word) => EQUIPMENT_HEADS.has(word));
    if (at < 0) continue;
    const found = equipmentIn(words.slice(0, at + 1).join(" "));
    if (!found) continue;
    const own = new Set(
      [...found.pans, ...found.aliases].flatMap((phrase) => nameWords(phrase)),
    );
    if (subjectWords.every((word) => own.has(word))) return found;
  }
  return undefined;
}

/** "a takoyaki pan", "an aebleskiver pan". */
function withArticle(phrase: string): string {
  return `${/^[aeiou]/.test(phrase) ? "an" : "a"} ${phrase}`;
}

/** The most open-web searches an equipment ask adds. */
export const EQUIPMENT_SEARCHES_MAX = 5;

/**
 * An equipment ask's open-web searches (62j): the dish's own first ("takoyaki
 * recipe", "aebleskiver recipe": the traditional ones), then the pan's uses
 * ("takoyaki pan recipes", "what to make in an aebleskiver pan") and its
 * ideas ("aebleskiver pan recipe ideas": the ones that make the most of it).
 * `main` is the first; with no dish (a milk frother), the pan's recipes.
 */
export function equipmentQueries(equipment: Equipment): {
  main: string;
  more: string[];
} {
  /* A dish searched by its first other name when it has one ("mountain
   * pie recipe" for a pie iron, never "pie recipe"). */
  const dishQueries = equipment.dishes
    .slice(0, 2)
    .map((dish) => `${DISH_ALIASES[dish]?.[0] ?? dish} recipe`);
  const first = equipment.pans[0];
  const last = equipment.pans.at(-1) ?? first;
  const uses = [
    `${first} recipes`,
    `what to make in ${withArticle(last)}`,
    `${last} recipe ideas`,
  ];
  const all = [...new Set([...dishQueries, ...uses])].slice(
    0,
    EQUIPMENT_SEARCHES_MAX,
  );
  return { main: all[0], more: all.slice(1) };
}

/**
 * A search title that lists the pan's uses (62j): "What to Make in a
 * Takoyaki Pan", "Things to Cook in an Aebleskiver Pan", "Uses for a Waffle
 * Iron", "… Pan Ideas" — a roundup to follow, never a recipe to read.
 */
export function usesListTitle(title: string): boolean {
  const text = setText(title);
  return (
    /\b(?:what|things?|foods?|recipes?)\s+(?:(?:you|i|we)\s+)?(?:can\s+)?(?:to\s+)?(?:make|cook|bake)\s+(?:in|with|on)\b/.test(
      text,
    ) ||
    /\b(?:uses|ways to use)\s+(?:for\s+)?(?:a|an|your|the|my)?\s*\S+/.test(
      text,
    ) ||
    /\bideas\b/.test(text)
  );
}

/** A multi-word alias's pattern: whole words, a plural "s" allowed. */
function aliasPattern(alias: string): string {
  return alias
    .split(" ")
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("\\s+");
}

/**
 * Whether a recipe's name names a dish the equipment is for (62j) —
 * "Takoyaki (Octopus Balls)", "Danish Ebelskiver", "Pancake Puffs" — and not
 * only the pan ("Takoyaki Pan Brownie Bites" names the pan, not takoyaki).
 */
export function namesEquipmentDish(
  name: string,
  equipment: Equipment,
): boolean {
  const text = ` ${(setText(name).match(/[a-z0-9'-]+/g) ?? []).join(" ")} `;
  const head = `${equipment.head}s?`;
  return equipment.aliases.some((alias) =>
    new RegExp(
      `(?<=\\s)${aliasPattern(alias)}s?(?=\\s)(?!\\s+${head}\\s)`,
    ).test(text),
  );
}

/**
 * Which group a page fits by its name, read in code (62j): with an
 * equipment ask whose groups are the usual dish and anything else ("two
 * standard and two non-standard"), a page that names the pan's dish is the
 * usual one (`namesEquipmentDish`) and any other is the other. `undefined`
 * when the groups are not such a pair, or the pan is named for no dish.
 */
export function equipmentGroup(
  name: string,
  groups: readonly Pick<SetGroup, "label">[],
  equipment: Equipment | undefined,
): number | undefined {
  if (!equipment || equipment.aliases.length === 0) return undefined;
  const styles = groups.map((group) => groupStyle(group.label));
  const standard = styles.indexOf("standard");
  const novel = styles.indexOf("novel");
  if (
    standard < 0 ||
    novel < 0 ||
    styles.lastIndexOf("standard") !== standard ||
    styles.lastIndexOf("novel") !== novel
  ) {
    return undefined;
  }
  return namesEquipmentDish(name, equipment) ? standard : novel;
}

/** At most this many roundups of an equipment ask are followed (58g's). */
export const EQUIPMENT_ROUNDUPS_MAX = 2;

/**
 * The roundups of an equipment ask worth following (62j), in search order:
 * those whose title names a pan ("15 Things to Make in a Takoyaki Pan") or
 * a dish it is for ("25 Aebleskiver Recipes"), at most
 * `EQUIPMENT_ROUNDUPS_MAX` — 58g's `roundupsToFollow` wants every word of
 * the subject, and "takoyaki or aebleskiver pan" is in no one title.
 */
export function equipmentRoundups<T extends { title: string }>(
  rows: readonly T[],
  equipment: Equipment,
): T[] {
  const terms = [...equipment.pans, ...equipment.aliases];
  return rows
    .filter(
      (row) => wholeWordRows([{ slug: "", name: row.title }], terms).length > 0,
    )
    .slice(0, EQUIPMENT_ROUNDUPS_MAX);
}

/**
 * Whether a wish the model read only restates the equipment (62j): its
 * words, framing aside, are all the pan's ("uses takoyaki", "uses a takoyaki
 * pan", "makes the most of the pan") — no recipe lists the pan or its dish
 * as an ingredient, so it is never a must, nor weighed.
 */
export function restatesEquipment(text: string, equipment: Equipment): boolean {
  const own = new Set(
    [equipment.head, ...equipment.pans, ...equipment.aliases]
      .flatMap((phrase) => phrase.split(" "))
      .map((word) => word.replace(/s$/, "")),
  );
  const words = (setText(text).match(/[a-z0-9'-]+/g) ?? []).filter(
    (word) => !RESTATE_FILLER.has(word),
  );
  return (
    words.length > 0 && words.every((word) => own.has(word.replace(/s$/, "")))
  );
}

/* ------------------------------------------------------------------ */
/* What you have, by whole words                                        */
/* ------------------------------------------------------------------ */

/**
 * The "already have" search (62j): its query, and the terms a row it finds
 * must name as whole words (`wholeWordRows`). An equipment ask whose pan is
 * named for a dish searches the dish and its other names ("takoyaki
 * aebleskiver ebelskiver ebleskiver pancake puffs"; each name a term, "pancake
 * puffs" as a phrase), never "pan", "pot", "iron" or "maker"; any other ask
 * searches its subject, each of its words a term.
 */
export function yoursQuery(
  subject: string,
  equipment?: Equipment,
): { query: string; terms: string[] } {
  if (equipment && equipment.aliases.length > 0) {
    return {
      query: equipment.aliases.join(" "),
      terms: [...equipment.aliases],
    };
  }
  return {
    query: subject,
    terms: setText(subject).match(/[a-z0-9'-]+/g) ?? [],
  };
}

/** A row of `recipe_search` as `wholeWordRows` reads it. */
export interface YoursRow {
  slug: string;
  name: string;
  tags?: readonly string[];
  description?: string;
  ingredients?: readonly string[];
}

/** A word's forms to match: itself and its plural or singular. */
function wordForms(word: string): string {
  const bare = word.replace(/(?:es|s)$/, "");
  const escaped = (bare.length >= 3 ? bare : word).replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
  return `${escaped}(?:s|es)?`;
}

/**
 * The rows of the "already have" search that name one of `terms` as whole
 * words (62j) — in the name, a tag, the description or an ingredient line,
 * a plural counting, a phrase's words in a row — so "pan" never finds panna
 * cotta or pancakes, as the search's prefix match does. A term of filler
 * only ("or", "the", "recipe": `nameWords`') is never matched; with none
 * left, every row stays.
 */
export function wholeWordRows<T extends YoursRow>(
  rows: readonly T[],
  terms: readonly string[],
): T[] {
  const phrases = [
    ...new Set(
      terms
        .map((term) => (setText(term).match(/[a-z0-9'-]+/g) ?? []).join(" "))
        .filter((term) => term && nameWords(term).length > 0),
    ),
  ];
  if (phrases.length === 0) return [...rows];
  const patterns = phrases.map(
    (phrase) =>
      new RegExp(
        `(?<![a-z0-9])${phrase.split(" ").map(wordForms).join("[\\s-]+")}(?![a-z0-9])`,
      ),
  );
  return rows.filter((row) => {
    const fields = [
      row.name,
      ...(row.tags ?? []),
      row.description ?? "",
      ...(row.ingredients ?? []),
    ].map((field) => setText(field));
    return patterns.some((pattern) =>
      fields.some((field) => pattern.test(field)),
    );
  });
}
