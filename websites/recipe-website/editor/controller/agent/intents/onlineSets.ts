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
import { courseOf, namesNutrient } from "../wishes";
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

/**
 * A part's number at `at` and the token after it: "2", "two", or "a couple
 * of" (2: "a couple of sweet and a couple of savory").
 */
function amountAt(
  tokens: readonly string[],
  at: number,
): { amount: number; next: number } | undefined {
  if (tokens[at] === "a" && tokens[at + 1] === "couple") {
    return { amount: 2, next: at + (tokens[at + 2] === "of" ? 3 : 2) };
  }
  const amount = amountOf(tokens[at]);
  return amount === undefined ? undefined : { amount, next: at + 1 };
}

/**
 * What a part's number counts when it is no kind of recipe (62j review):
 * time, people, a unit or an amount an ingredient line would say ("2 cups",
 * "3 days", "2 adults", "2 eggs and 1 banana").
 */
const UNIT_WORDS = new Set(
  (
    "minute minutes min mins hour hours hr hrs day days week weeks night " +
    "nights month months year years people persons person adults adult kids " +
    "kid children child guests guest teens toddlers babies eaters servings " +
    "serving portions portion cups cup c tbsp tbs tbsps tsp tsps " +
    "tablespoons tablespoon teaspoons teaspoon oz ounces ounce fl lb lbs " +
    "pound pounds g grams gram kg kilos ml l liters liter litres litre qt " +
    "quart quarts pint pints pt gallon gallons inch inches in cm mm degrees " +
    "calories calorie kcal ingredients ingredient steps step meals meal " +
    "courses times x dozen eggs egg yolks yolk whites bananas banana cans " +
    "can jars jar cloves clove sticks stick slices slice pieces piece " +
    "packages package pkg pkgs packets packet bags bag boxes box bottles " +
    "bottle bunches bunch heads head sprigs sprig stalks stalk ribs pinch " +
    "pinches dash dashes drops drop scoops scoop handfuls handful loaves loaf " +
    "sheets leaves leaf fillets fillet breasts breast thighs thigh legs " +
    "wings drumsticks chops links strips lemons lemon limes lime oranges " +
    "orange onions onion shallots potatoes potato apples apple pears pear " +
    "peaches peach tomatoes tomato carrots carrot avocados avocado " +
    "cucumbers cucumber zucchini zucchinis peppers pepper jalapenos " +
    "of to or more less fewer and than"
  ).split(" "),
);

/** Words before an amount that make the first word after it a unit's. */
const SIZE_WORDS = new Set(
  "large small medium big ripe whole heaping heaped level scant extra-large jumbo".split(
    " ",
  ),
);

/**
 * Words before a part's number that say it counts something else (62j
 * review): people fed ("for 2 adults and 2 kids", "serves 4"), an amount
 * used ("with 2 eggs and 1 banana", "using 3 apples"), what one makes.
 */
const NOT_A_GROUP_BEFORE = new Set(
  (
    "for feed feeds feeding serve serves serving with use uses using used " +
    "makes yield yields yielding have has had got bought contain contains " +
    "containing per"
  ).split(" "),
);

/**
 * A number fused into a dish's name (62j review): "three cheese lasagna",
 * "five spice chicken", "one pot pasta", "one pan chicken", "two bite
 * brownies", "seven layer dip", "three bean salad".
 */
const FUSED_WORDS = new Set(
  (
    "cheese cheeses spice spices pot pan bite bites layer layers bean beans " +
    "bowl skillet sheet alarm grain grains seed seeds nut nuts berry milk " +
    "milks color colour flavor flavour tone star"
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

/** What joins the parts of a split: "and", "plus", "&", a comma, a colon. */
const JOINS = new Set(["and", "plus", "&", ",", ":"]);

/**
 * A qualifier's lead (62j re-review): "under", "at least", "with no" — a
 * clause that ends a group's kind when a number or a nutrient follows it
 * ("2 salads under 500 calories" is 2 × salads; the read's "under 500
 * calories" stays its must).
 */
const QUALIFIER_LEADS: readonly (readonly string[])[] = [
  ["under"],
  ["over"],
  ["below"],
  ["above"],
  ["without"],
  ["at", "least"],
  ["at", "most"],
  ["less", "than"],
  ["more", "than"],
  ["fewer", "than"],
  ["no", "more", "than"],
  ["no", "less", "than"],
  ["up", "to"],
  ["with", "no"],
  ["with", "less"],
  ["with", "more"],
];

/**
 * Whether a qualifier clause starts at `at` (62j re-review): its lead,
 * then a number ("under 500 calories", "at least 30 g protein") or a
 * nutrient's words ("with no added sugar", "without salt"); a "with"
 * before it is the clause's too ("with at least 30 g protein", "with 30 g
 * protein").
 */
function qualifierAt(tokens: readonly string[], at: number): boolean {
  if (tokens[at] === "with" && qualifierAt(tokens, at + 1)) return true;
  return [...QUALIFIER_LEADS, ["with"]].some((lead) => {
    if (!lead.every((word, index) => tokens[at + index] === word)) {
      return false;
    }
    const after = tokens.slice(at + lead.length, at + lead.length + 2);
    return (
      /^\d/.test(after[0] ?? "") ||
      (after.length > 0 && namesNutrient(after.join(" ")))
    );
  });
}

/**
 * Dishes and courses a part can name (62j re-review), singular — with the
 * course words `wishes.ts` reads (`courseOf`: soup, salad, side, dessert,
 * drink, breakfast …). A later part that names one is a group of its own
 * ("3 soups, 1 salad and 1 bread"), never a kind of the first part.
 */
const DISH_NOUNS = new Set(
  (
    "bread pie tart cake cupcake cheesecake cookie brownie blondie bar " +
    "muffin scone biscuit roll bun loaf pastry croissant donut doughnut " +
    "pancake waffle crepe fritter dumpling cobbler crumble pudding custard " +
    "mousse sorbet gelato candy fudge truffle cocktail mocktail punch " +
    "spritz smoothie shake milkshake lemonade tea coffee latte stew chili " +
    "chowder bisque casserole curry pasta noodle pizza taco burrito " +
    "enchilada sandwich burger wrap dip sauce dressing salsa quiche " +
    "frittata omelet omelette risotto gratin roast kebab skewer flatbread " +
    "cracker granola porridge sundae jam pickle"
  ).split(" "),
);

/** A word's singulars to look up: "pies" → "pie", "punches" → "punch". */
function singularForms(word: string): string[] {
  const forms = [word];
  if (/ies$/.test(word)) forms.push(`${word.slice(0, -3)}y`);
  if (/es$/.test(word)) forms.push(word.slice(0, -2));
  if (/s$/.test(word)) forms.push(word.slice(0, -1));
  return forms;
}

/**
 * Whether a part's kind names a dish or a course of its own (62j
 * re-review): "salad", "pies", "mocktails", "cookie", "sides" — and not
 * when it only says what goes in ("with chicken", "no dairy").
 */
function namesDish(label: string): boolean {
  const words = label.split(" ");
  if (/^(?:with|without|no|using|uses?|made)$/.test(words[0] ?? "")) {
    return false;
  }
  return words.some((word) =>
    singularForms(word).some(
      (form) => DISH_NOUNS.has(form) || courseOf(form) !== undefined,
    ),
  );
}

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
  return amountAt(tokens, leadAt(tokens, at).next) !== undefined;
}

/** One part read: its group, where it ends, and whether a recipe noun ended it. */
interface Part {
  group: SetGroup;
  end: number;
  noun: boolean;
}

/** A part read at `at`, or `undefined`. */
function partAt(tokens: readonly string[], at: number): Part | undefined {
  const { op, next } = leadAt(tokens, at);
  const number = amountAt(tokens, next);
  if (!number) return undefined;
  const words: string[] = [];
  let index = number.next;
  let noun = false;
  for (; index < tokens.length && words.length < 6; index++) {
    const token = tokens[index];
    if (RECIPE_NOUN.test(token)) {
      index += 1;
      noun = true;
      break;
    }
    if (token === "," || token === ":" || PART_STOP.has(token)) break;
    /* 62j re-review: "2 salads under 500 calories" is 2 × salads. */
    if (qualifierAt(tokens, index)) break;
    if (JOINS.has(token) && startsPart(tokens, index + 1)) break;
    if (amountOf(token) !== undefined) break;
    words.push(token);
  }
  /* "and" ending a kind joins the next part, never the kind. */
  while (words.length > 0 && JOINS.has(words[words.length - 1])) words.pop();
  if (words.length === 0) return undefined;
  /* 62j review: a unit or an amount ("2 cups", "2 large eggs"), never a kind;
   * nor a number fused into a dish's name ("three cheese lasagna"). */
  if (
    UNIT_WORDS.has(words[0]) ||
    (SIZE_WORDS.has(words[0]) && UNIT_WORDS.has(words[1] ?? "")) ||
    FUSED_WORDS.has(words[0])
  ) {
    return undefined;
  }
  if (nameWords(words.join(" ")).length === 0) return undefined;
  return {
    group: { amount: number.amount, label: words.join(" "), op },
    end: index,
    noun,
  };
}

/** A split count an ask names, and the ask's words without it. */
export interface SplitCount {
  groups: SetGroup[];
  /** The ask without the split's words, for a total it states (`askedCount`). */
  rest: string;
  /**
   * 62j review: the total a part before the groups states ("3 dessert
   * recipes, 2 chocolate and 1 fruit"; "3 soups: two vegetarian and …").
   */
  total?: number;
}

/**
 * How the first of `parts` reads (62j review, re-review): the total the
 * rest split only when every later part modifies its kind — none names a
 * dish or a course of its own (`namesDish`: "2 chocolate and 1 fruit", "2
 * vegetarian and 1 with chicken", "two standard and two non-standard") —
 * and two at least follow it, after a colon ("3 soups: two vegetarian and
 * two with beans") or a comma when it names a dish or ends in a recipe
 * noun ("3 soups, 2 vegetarian and 2 with beans", "3 dessert recipes, 2
 * chocolate and 2 fruit"). When a later part names a dish ("3 soups, 1
 * salad and 1 bread", "4 cookie recipes, 2 pies and 2 cakes"), every part
 * is a group — after a comma; after a colon ("3 desserts: 2 cakes and 1
 * pie") the reading is unsure. So is a first part that names neither when
 * the rest add up to no more than it ("2 sweet, 1 savory and 1 spicy");
 * when they add up to more ("1 sweet, 2 savory and 1 spicy") all are
 * groups. Unsure is no split, as main read it.
 */
function statesTotal(
  parts: readonly Part[],
  joins: readonly string[],
): "total" | "groups" | "unsure" {
  if (parts.length < 3) return "groups";
  const rest = parts.slice(1);
  const dish = rest.some((part) => namesDish(part.group.label));
  if (joins[0] === ":") return dish ? "unsure" : "total";
  if (joins[0] !== "," || dish) return "groups";
  if (parts[0].noun || namesDish(parts[0].group.label)) return "total";
  const sum = rest.reduce((total, part) => total + part.group.amount, 0);
  return sum <= parts[0].group.amount ? "unsure" : "groups";
}

/**
 * The split count an ask names (62j): two or more parts, each a number and
 * a kind, joined by "and", "plus", "&", a comma or a colon — "at least two
 * standard and two non-standard recipes", "2 vegetarian and 1 with
 * chicken", "one sweet, two savory", "a couple of sweet and a couple of
 * savory". A part's kind is one to six words, up to a recipe noun
 * ("recipes", "ones"), the next part, a comma, or a word that ends it
 * ("that", "for", "to"); never a unit or an amount ("2 cups", "2 eggs and 1
 * banana"), people ("for 2 adults and 2 kids") or a number in a dish's name
 * ("three cheese lasagna"). A first part that states the total
 * (`statesTotal`: "3 dessert recipes, 2 chocolate and 1 fruit") is the
 * total, not a group. `undefined` when the ask names none. The first split
 * found, at most `SET_GROUPS_MAX` groups.
 */
export function splitCount(ask: string): SplitCount | undefined {
  const sentences = setText(ask).split(/[.!?;\n]+/);
  for (const [index, sentence] of sentences.entries()) {
    const tokens =
      sentence.replace(/([,:])/g, " $1 ").match(/[a-z0-9'&-]+|[,:]/g) ?? [];
    for (let at = 0; at < tokens.length; at++) {
      if (!startsPart(tokens, at)) continue;
      /* "for 2 adults and 2 kids", "with 2 eggs and 1 banana". */
      if (at > 0 && NOT_A_GROUP_BEFORE.has(tokens[at - 1])) continue;
      const parts: Part[] = [];
      const joins: string[] = [];
      let start = at;
      let part = partAt(tokens, at);
      while (part && parts.length < SET_GROUPS_MAX + 1) {
        /* "at least two standard and two non-standard": the lead holds for
         * a later part that says none. */
        const said = leadAt(tokens, start).next !== start;
        parts.push(
          parts.length > 0 && !said
            ? { ...part, group: { ...part.group, op: parts.at(-1)!.group.op } }
            : part,
        );
        let next = part.end;
        const joined = tokens
          .slice(part.end)
          .findIndex((token) => !JOINS.has(token));
        const between = tokens.slice(
          part.end,
          joined < 0 ? tokens.length : part.end + joined,
        );
        next += between.length;
        if (between.length === 0 || !startsPart(tokens, next)) break;
        joins.push(
          between.includes(":") ? ":" : between.includes(",") ? "," : "and",
        );
        start = next;
        part = partAt(tokens, next);
      }
      const reading = statesTotal(parts, joins);
      if (reading === "unsure") return undefined;
      const total = reading === "total" ? parts[0].group.amount : undefined;
      const groups = parts
        .slice(total !== undefined ? 1 : 0)
        .slice(0, SET_GROUPS_MAX)
        .map((each) => each.group);
      if (groups.length >= 2) {
        const end = parts.at(-1)!.end;
        const rest = [
          ...sentences.slice(0, index),
          [...tokens.slice(0, at), ...tokens.slice(end)].join(" "),
          ...sentences.slice(index + 1),
        ].join(". ");
        return { groups, rest, ...(total !== undefined ? { total } : {}) };
      }
    }
  }
  return undefined;
}

/** Vague counts ("a few", "a couple of", "several"): no total stated. */
const VAGUE_COUNT =
  /\b(?:a\s+)?(?:few|couple(?:\s+of)?|several|some|handful(?:\s+of)?)\b/g;

/**
 * The total an ask that splits its count states (62j review): a first part
 * that is the total (`SplitCount.total`), else a number the rest of the
 * ask counts recipes with ("Find 6 recipes: …"); never a vague "a few".
 */
export function splitStated(split: SplitCount): number | undefined {
  return split.total ?? askedCount(split.rest.replace(VAGUE_COUNT, " "));
}

/** How many the groups of a split add up to. */
export function splitSum(split: {
  groups: readonly Pick<SetGroup, "amount">[];
}): number {
  return split.groups.reduce((total, group) => total + group.amount, 0);
}

/**
 * The count of an ask that splits it (62j): a total the ask states, else
 * the groups' sum ("Find 6 recipes: 2 vegetarian and 1 with chicken" is 6;
 * "a few … at least two standard and two non-standard" is 4; "3 dessert
 * recipes, 2 chocolate and 2 fruit" is 3, and the run says the groups add
 * up to more), at most `INTENT_COUNT_MAX`.
 */
export function splitTotal(split: SplitCount): number {
  return Math.min(INTENT_COUNT_MAX, splitStated(split) ?? splitSum(split));
}

/**
 * A follow-up's quotas shared out over its count (62j review, Dj9): the
 * quotas it carries when they fit in it; else one for each group, then the
 * rest in turn, none past its own number — "2 more" of "2 × standard" and
 * "2 × non-standard" is one of each. A count smaller than the groups gives
 * none: the follow-up looks for any, as before 62j.
 */
export function scaleQuotas(
  groups: readonly SetGroup[],
  count: number,
): SetGroup[] {
  if (splitSum({ groups }) <= count) return [...groups];
  if (count < groups.length) return [];
  const amounts = groups.map(() => 1);
  let left = count - groups.length;
  while (left > 0) {
    let gave = false;
    for (const [index, group] of groups.entries()) {
      if (left === 0) break;
      if (amounts[index] < group.amount) {
        amounts[index] += 1;
        left -= 1;
        gave = true;
      }
    }
    if (!gave) break;
  }
  return groups.map((group, index) => ({ ...group, amount: amounts[index] }));
}

/**
 * The picks held first within the count and the quotas (62j review, Dj10),
 * in the judge's order: each takes a place in its group while the group
 * has room, else a place no group claims (the count past the quotas' sum),
 * else none — the picks that would have been the first `count` before 62j,
 * and the only ones that keep the judge's reason (53b's Db1).
 */
export function heldFirst(
  picks: readonly { n: number; group?: number }[],
  groups: readonly Pick<SetGroup, "amount">[],
  count: number,
): Set<number> {
  const held = new Set<number>();
  const taken = groups.map(() => 0);
  let free = Math.max(0, count - splitSum({ groups }));
  for (const pick of picks) {
    if (held.size >= count) break;
    const group = pick.group;
    if (
      group !== undefined &&
      group < groups.length &&
      taken[group] < groups[group].amount
    ) {
      taken[group] += 1;
      held.add(pick.n);
    } else if (free > 0) {
      free -= 1;
      held.add(pick.n);
    }
  }
  return held;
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

/**
 * Whether a wish is one group's own kind (62j review): its words, framing
 * aside, are all of one group's ("with chicken", "uses chicken" of "1 with
 * chicken"). A must the read made of a group is left out only so — never
 * for one word it shares with a group ("uses banana"), and never when it
 * has a number or names a nutrient (62j re-review: "under 500 calories" is
 * every recipe's must, whatever a group's words say).
 */
export function isGroupKind(
  text: string,
  groups: readonly Pick<SetGroup, "label">[],
): boolean {
  if (/\d/.test(text) || namesNutrient(text)) return false;
  const own = kindWords(text);
  return (
    own.length > 0 &&
    groups.some((group) => {
      const kind = new Set(kindWords(group.label));
      return own.every((word) => kind.has(word));
    })
  );
}

/* ------------------------------------------------------------------ */
/* Equipment                                                            */
/* ------------------------------------------------------------------ */

/** A piece of equipment the code knows by name (62j review). */
interface KnownEquipment {
  /** Its names, as `setText` gives them, each ending in its head word. */
  names: readonly string[];
  /** The dish it is named for ("takoyaki"), when it is one dish's. */
  dish?: string;
  /**
   * 63c (F6): other dishes made in it, each as a search would say it —
   * what "things to make in a takoyaki pan" is after when the person
   * already has the dish it is named for.
   */
  others?: readonly string[];
  /**
   * Case y (2026-12-20): versions of its dish that make more of the pan,
   * each as a search would say it — the other side of the dish ("dessert
   * takoyaki" of a savory ball, "savory aebleskiver" of a sweet one), the
   * pages a "non-standard" quota is after. The pan's own uses ("takoyaki
   * pan recipes") answer roundups whose recipes are in their text, never
   * linked, and the dish's own search answers the classic again.
   */
  twists?: readonly string[];
  /**
   * An everyday appliance or pan ("slow cooker", "sheet pan", "air fryer"):
   * equipment only when the ask is about using one ("recipes for my air
   * fryer"); otherwise a way a dish is cooked, read as main reads it.
   */
  everyday?: boolean;
}

/**
 * The equipment the code reads (62j review): a known name, never any
 * "<word> pan|pot|tin" ("one pot", "stock pot" and "pie pan" are no such).
 */
const KNOWN_EQUIPMENT: readonly KnownEquipment[] = [
  {
    names: [
      "takoyaki pan",
      "takoyaki maker",
      "takoyaki grill",
      "takoyaki plate",
    ],
    dish: "takoyaki",
    others: [
      "paniyaram",
      "kanom krok",
      "poffertjes",
      "aebleskiver",
      "takoyaki pan egg bites",
      "takoyaki pan cake pops",
    ],
    twists: ["dessert takoyaki", "sweet takoyaki"],
  },
  {
    names: [
      "aebleskiver pan",
      "ebelskiver pan",
      "ebleskiver pan",
      "aebelskiver pan",
      "aebleskiver maker",
      "ebelskiver maker",
      "pancake puff pan",
    ],
    dish: "aebleskiver",
    others: [
      "paniyaram",
      "kanom krok",
      "poffertjes",
      "takoyaki",
      "aebleskiver pan egg bites",
      "aebleskiver pan cake pops",
    ],
    twists: ["savory aebleskiver", "stuffed aebleskiver"],
  },
  { names: ["waffle iron", "waffle maker"], dish: "waffle" },
  {
    names: ["pie iron", "mountain pie iron", "pudgy pie iron", "camp pie iron"],
    dish: "pie",
  },
  { names: ["pizzelle iron", "pizzelle maker"], dish: "pizzelle" },
  {
    names: ["madeleine pan", "madeleine mold", "madeleine mould"],
    dish: "madeleine",
  },
  { names: ["donut pan", "doughnut pan", "donut maker"], dish: "donut" },
  { names: ["popover pan"], dish: "popover" },
  { names: ["panini press", "panini maker"], dish: "panini" },
  { names: ["tortilla press"], dish: "tortilla" },
  { names: ["milk frother"] },
  {
    names: [
      "crock pot",
      "crockpot",
      "slow cooker",
      "instant pot",
      "instapot",
      "pressure cooker",
      "multicooker",
      "air fryer",
      "dutch oven",
      "cast iron skillet",
      "cast iron pan",
      "cast-iron skillet",
      "cast-iron pan",
      "sheet pan",
      "muffin tin",
      "muffin pan",
      "bundt pan",
      "springform pan",
      "rice cooker",
      "bread machine",
      "ice cream maker",
      "wok",
      "griddle",
      "pizza stone",
      "smoker",
      "dehydrator",
      "spiralizer",
    ],
    everyday: true,
  },
];

/** Each known name, singular, to its equipment. */
const KNOWN_BY_NAME = new Map(
  KNOWN_EQUIPMENT.flatMap((known) =>
    known.names.map((name) => [name, known] as const),
  ),
);

/** The last word of a known name: what makes a phrase equipment. */
const EQUIPMENT_HEADS = new Set(
  [...KNOWN_BY_NAME.keys()].map((name) => name.split(" ").at(-1)!),
);

/** Words before a known name that leave it as it is: "my", "mini", "cast iron". */
const EQUIPMENT_LEAD = new Set(
  (
    "a an the my our your his her their mini small large big electric " +
    "nonstick non-stick stovetop cast iron cast-iron new old"
  ).split(" "),
);

/** Other names of a dish a pan is named for, as `setText` gives them. */
const DISH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  aebleskiver: ["aebleskiver", "ebelskiver", "ebleskiver", "pancake puffs"],
  takoyaki: ["takoyaki"],
  /* A pie iron's pie is a sandwich toasted shut, never any pie. */
  pie: ["mountain pie", "pudgy pie", "hobo pie", "campfire pie"],
  donut: ["donut", "doughnut"],
};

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
  /** 62j review: an everyday appliance or pan ("slow cooker"). */
  everyday?: boolean;
  /** 63c (F6): other dishes made in the pans, as searches say them. */
  others?: string[];
  /** Case y: versions of the dishes that make more of the pans, each
   * pan's first before any's second ("dessert takoyaki", "savory
   * aebleskiver", "sweet takoyaki"). */
  twists?: string[];
}

/**
 * 63c (F6): words of a subject that say only that it is something to make
 * — "takoyaki pan dishes", "things to make in a takoyaki pan" — never a
 * dish beside the pan.
 */
const EQUIPMENT_FILLER =
  /^(?:recipes?|ideas?|uses?|dish(?:es)?|things?|foods?|stuff|treats?|snacks?|creations?|meals?)$/;

/** Lists taken in turn: each one's first, then each one's second, … */
function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let rank = 0; rank < longest; rank++) {
    for (const list of lists) if (rank < list.length) out.push(list[rank]);
  }
  return out;
}

/** A head's singular: "pans" → "pan", "presses" → "press". */
function singularHead(word: string): string {
  if (/(?:ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word)) return word.slice(0, -1);
  return word;
}

/** A kind's words to its known equipment and the name it matched, the
 * lead words aside ("my mini takoyaki" → "takoyaki pan"). */
function knownKind(
  words: readonly string[],
  head: string,
): { known: KnownEquipment; name: string } | undefined {
  for (let at = 0; at <= words.length; at++) {
    const name = [...words.slice(at), head].join(" ");
    const known = KNOWN_BY_NAME.get(name);
    if (known) return { known, name };
    if (at < words.length && !EQUIPMENT_LEAD.has(words[at])) return undefined;
  }
  return undefined;
}

/**
 * Equipment named by a phrase that ends in its head (62j review): every
 * kind it names is a known name ("takoyaki or aebleskiver pan"), else
 * `undefined` — "one pot", "stock pot", "pie pan", "pulled pork slow
 * cooker" are none.
 */
function equipmentIn(phrase: string): Equipment | undefined {
  const words = (setText(phrase).match(/[a-z0-9'-]+/g) ?? []).filter(
    (word) => !EQUIPMENT_FILLER.test(word),
  );
  const last = words.at(-1);
  if (!last) return undefined;
  const head = singularHead(last);
  if (!EQUIPMENT_HEADS.has(head)) return undefined;
  const kinds: string[][] = [[]];
  for (const word of words.slice(0, -1)) {
    if (word === "or" || word === "and" || word === ",") {
      if (kinds.at(-1)!.length > 0) kinds.push([]);
      continue;
    }
    kinds.at(-1)!.push(word);
  }
  const named = kinds.filter((kind) => kind.length > 0);
  const found =
    named.length > 0
      ? named.map((kind) => knownKind(kind, head))
      : [knownKind([], head)];
  if (found.some((each) => !each)) return undefined;
  const matched = found as { known: KnownEquipment; name: string }[];
  const known = matched.map((each) => each.known);
  /* "slow cooker or takoyaki pan": one kind of thing or the other. */
  const everyday = known.every((each) => each.everyday);
  if (!everyday && known.some((each) => each.everyday)) return undefined;
  const pans = [...new Set(matched.map((each) => each.name))];
  const dishes = [
    ...new Set(known.flatMap((each) => (each.dish ? [each.dish] : []))),
  ];
  const aliases = [
    ...new Set(dishes.flatMap((dish) => DISH_ALIASES[dish] ?? [dish])),
  ];
  const others = [
    ...new Set(known.flatMap((each) => each.others ?? [])),
  ].filter((other) => !dishes.includes(other));
  const twists = [
    ...new Set(interleave(known.map((each) => each.twists ?? []))),
  ];
  return {
    head,
    pans,
    dishes,
    aliases,
    ...(everyday ? { everyday } : {}),
    ...(others.length > 0 ? { others } : {}),
    ...(twists.length > 0 ? { twists } : {}),
  };
}

/**
 * Where an ask names its equipment: "use a takoyaki and/or aebleskiver
 * pan", "made in my waffle iron", "with a milk frother", "for my pie iron".
 */
const USES_EQUIPMENT =
  /\b(?:use|uses|using|in|with|for|on)\s+(a|an|my|our|the|your)\s+/g;

/**
 * The equipment an ask is about (62j): its subject when that is a known
 * piece of equipment ("takoyaki or aebleskiver pan", "waffle iron", "milk
 * frother"; never "hot pot", "one pot" or "pancakes in a takoyaki pan"),
 * else the equipment the ask says the recipes use ("recipes that use a
 * takoyaki pan") when the subject is nothing beside it. An everyday
 * appliance or pan ("slow cooker", "air fryer", "sheet pan") only when the
 * ask is about using one's own ("recipes for my air fryer") — otherwise it
 * is how a dish is cooked, read as before 62j. `undefined` when neither
 * names one.
 */
export function equipmentOf(subject: string, ask = ""): Equipment | undefined {
  const text = setText(ask);
  /* 63c (F6): "things to make in a takoyaki pan" is nothing beside the
   * pan — R4's subject "takoyaki pan dishes" was searched as a dish. */
  const subjectWords = nameWords(
    (setText(subject).match(/[a-z0-9'-]+/g) ?? [])
      .filter((word) => !EQUIPMENT_FILLER.test(word))
      .join(" "),
  );
  /** Whether the ask says the recipes use the person's own `found`. */
  const ownUse = (found: Equipment) =>
    found.pans.some((pan) =>
      new RegExp(
        `\\b(?:use|uses|using|in|with|for)\\s+(?:my|our)\\s+(?:\\S+\\s+){0,2}${pan.replace(/\s+/g, "\\s+")}s?\\b`,
      ).test(text),
    );
  const own = equipmentIn(subject);
  if (own && (!own.everyday || ownUse(own))) return own;
  if (own) return undefined;
  /* The ask's equipment only when the subject is nothing beside it
   * ("takoyaki" of "a takoyaki pan"): "pulled pork … in the slow cooker"
   * is pulled pork, cooked a way. */
  for (const match of text.matchAll(USES_EQUIPMENT)) {
    /* The first head word within six words names the equipment. */
    const words = (
      text.slice((match.index ?? 0) + match[0].length).match(/[a-z0-9'-]+/g) ??
      []
    ).slice(0, 6);
    const at = words.findIndex((word) =>
      EQUIPMENT_HEADS.has(singularHead(word)),
    );
    if (at < 0) continue;
    const found = equipmentIn(words.slice(0, at + 1).join(" "));
    if (!found) continue;
    if (found.everyday && !/^(?:my|our)$/.test(match[1])) continue;
    const named = new Set(
      [...found.pans, ...found.aliases].flatMap((phrase) => nameWords(phrase)),
    );
    if (subjectWords.every((word) => named.has(word))) return found;
  }
  return undefined;
}

/** "a takoyaki pan", "an aebleskiver pan". */
function withArticle(phrase: string): string {
  return `${/^[aeiou]/.test(phrase) ? "an" : "a"} ${phrase}`;
}

/** The most open-web searches an equipment ask adds. */
export const EQUIPMENT_SEARCHES_MAX = 5;

/** Case y: the most searches for the dish's versions ("dessert takoyaki
 * recipe") an ask with a non-standard quota adds to those. */
export const EQUIPMENT_TWISTS_MAX = 2;

/**
 * An equipment ask's open-web searches (62j): the dish's own first ("takoyaki
 * recipe", "aebleskiver recipe": the traditional ones), then the pan's uses
 * ("takoyaki pan recipes", "what to make in an aebleskiver pan") and its
 * ideas ("aebleskiver pan recipe ideas": the ones that make the most of it).
 * `main` is the first; with no dish (a milk frother), the pan's recipes.
 *
 * Case y (2026-12-20): with a `novel` quota ("two non-standard"), the
 * dish's versions that make more of the pan next ("dessert takoyaki
 * recipe", "savory aebleskiver recipe": `twists`, at most
 * `EQUIPMENT_TWISTS_MAX`) — the pan's uses answered only roundups whose
 * recipes are in their text and classic pages, so three Claude runs held
 * no non-standard page.
 */
export function equipmentQueries(
  equipment: Equipment,
  { novel = false }: { novel?: boolean } = {},
): {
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
  const twists = novel
    ? (equipment.twists ?? [])
        .slice(0, EQUIPMENT_TWISTS_MAX)
        .map((twist) => `${twist} recipe`)
    : [];
  const all = [...new Set([...dishQueries, ...twists, ...uses])].slice(
    0,
    EQUIPMENT_SEARCHES_MAX + twists.length,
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

/**
 * 63c (F6): the equipment as one of its dishes' alone — "takoyaki" of
 * "takoyaki or aebleskiver pan" — for readings that are about one dish
 * (`equipmentDishName`).
 */
export function dishEquipment(equipment: Equipment, dish: string): Equipment {
  return {
    ...equipment,
    dishes: [dish],
    aliases: [...(DISH_ALIASES[dish] ?? [dish])],
  };
}

/**
 * 63c (F6): the dishes the equipment is named for that the person already
 * has, each with the recipe that is it: one whose name is the plain
 * classic dish (`equipmentDishName`: "Takoyaki", "Danish Aebleskiver
 * Recipe", "Æbleskiver (Danish Pancake Balls)" — never a version of it,
 * "Ebelskivers with Lingonberry Jam").
 */
export function ownedNamesakes<T extends { name: string }>(
  equipment: Equipment,
  recipes: readonly T[],
): Map<string, T> {
  const owned = new Map<string, T>();
  for (const dish of equipment.dishes) {
    const only = dishEquipment(equipment, dish);
    const recipe = recipes.find(
      (each) => equipmentDishName(each.name, only) === "classic",
    );
    if (recipe) owned.set(dish, recipe);
  }
  return owned;
}

/**
 * 63c (F6): the recipe of yours a page's name is the namesake dish of — a
 * plain classic "Authentic Aebleskiver", "Aebleskiver" or "Original Recipe
 * for Danish Aebleskiver (Pancake balls)" beside your "Danish Aebleskiver
 * Recipe" — or `undefined`: a version ("Nutella Dessert Takoyaki") or
 * another dish is something else to make in the pan.
 */
export function namesakeOf<T extends { name: string }>(
  name: string,
  equipment: Equipment,
  owned: ReadonlyMap<string, T>,
): T | undefined {
  for (const [dish, recipe] of owned) {
    if (equipmentDishName(name, dishEquipment(equipment, dish)) === "classic") {
      return recipe;
    }
  }
  return undefined;
}

/**
 * 63c (F6): an equipment ask's searches when the person already has the
 * dish the pan is named for — the pan's uses first ("aebleskiver pan
 * recipes", "what to make in an aebleskiver pan"), then other dishes made
 * in it the person has none of (`others`, `have` says which they have:
 * "paniyaram recipe", "kanom krok recipe"), then its ideas; the dish's own
 * search only for a dish they lack. At most `EQUIPMENT_SEARCHES_MAX`.
 */
export function usesQueries(
  equipment: Equipment,
  {
    owned,
    have,
  }: { owned: ReadonlySet<string>; have: (dish: string) => boolean },
): { main: string; more: string[] } {
  const first = equipment.pans[0];
  const last = equipment.pans.at(-1) ?? first;
  const lacked = equipment.dishes
    .filter((dish) => !owned.has(dish))
    .slice(0, 2)
    .map((dish) => `${DISH_ALIASES[dish]?.[0] ?? dish} recipe`);
  const others = (equipment.others ?? [])
    .filter((other) => !have(other))
    .slice(0, 2)
    .map((other) => `${other} recipe`);
  const all = [
    ...new Set([
      `${first} recipes`,
      ...lacked,
      `what to make in ${withArticle(last)}`,
      ...others,
      `${last} recipe ideas`,
    ]),
  ].slice(0, EQUIPMENT_SEARCHES_MAX);
  return { main: all[0], more: all.slice(1) };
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
 * Words beside a dish's name that keep it the classic dish (62j review):
 * "Traditional Osaka Takoyaki", "Danish Aebleskiver with Jam", "Takoyaki
 * (Octopus Balls)", "Grandma's Apple Aebleskivers", 65g2: "Buttermilk
 * Aebleskivers" (the classic batter) — never "Chocolate
 * Aebleskivers" or "Cheesy Pizza Takoyaki", which are versions of it.
 */
const CLASSIC_WORDS = new Set(
  (
    "traditional traditionally classic classics authentic original real " +
    "osaka japanese japan danish denmark scandinavian nordic octopus tako " +
    "ball balls puff puffs pancake pancakes easy simple basic homemade " +
    "home-made best perfect favorite favourite grandma's grandmas mom's moms " +
    "mormor's christmas street food style the a an and with or of in recipe " +
    "recipes how to make made grilled filled jam sugar powdered apple apples " +
    "applesauce sauce mayo mayonnaise bonito flakes aonori fried for buttermilk"
  ).split(" "),
);

/**
 * How a recipe's name stands to the dish the equipment is for (62j
 * review): `"classic"` — the dish's name with at most classic words
 * ("Takoyaki (Octopus Balls)", "Danish Ebelskiver"); `"version"` — the
 * dish's name with others ("Chocolate Aebleskivers", "Cheesy Pizza
 * Takoyaki"); `"other"` — not the dish ("Takoyaki Pan Brownie Bites" names
 * only the pan).
 */
export function equipmentDishName(
  name: string,
  equipment: Equipment,
): "classic" | "version" | "other" {
  if (!namesEquipmentDish(name, equipment)) return "other";
  let text = ` ${(setText(name).match(/[a-z0-9'-]+/g) ?? []).join(" ")} `;
  for (const phrase of [...equipment.pans, ...equipment.aliases]) {
    text = text.replace(
      new RegExp(`(?<=\\s)${aliasPattern(phrase)}s?(?=\\s)`, "g"),
      " ",
    );
  }
  const rest = text.split(/\s+/).filter((word) => word && !/^\d+$/.test(word));
  return rest.every((word) => CLASSIC_WORDS.has(word)) ? "classic" : "version";
}

/**
 * Which group a page fits by its name, read in code (62j): with an
 * equipment ask whose groups are the usual dish and anything else ("two
 * standard and two non-standard"), a page whose name is the plain classic
 * dish is the usual one, and a page that does not name the dish is the
 * other (`equipmentDishName`). A version that keeps the dish's name
 * ("Chocolate Aebleskivers") is the judge's to place: `undefined`, as when
 * the groups are not such a pair or the pan is named for no dish. Online
 * reads this only to settle a group the judge gave, never to put a page
 * the judge left out into one (62j review).
 *
 * Case y (2026-12-20): a version named by one of the pan's `twists`
 * ("Savory Potato Aebleskivers", "Chocolate Takoyaki Dessert Balls") is
 * the other: the run searched it for that quota, and the judge put both
 * savory aebleskiver pages in "standard".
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
  const named = equipmentDishName(name, equipment);
  if (named === "version" && namesTwist(name, equipment)) return novel;
  return named === "classic" ? standard : named === "other" ? novel : undefined;
}

/**
 * Case y: whether a name says one of the equipment's `twists` beside its
 * dish ("dessert" of "dessert takoyaki" in "Chocolate Takoyaki Dessert
 * Balls"), by a word's first four letters ("savoury", "sweets").
 */
export function namesTwist(name: string, equipment: Equipment): boolean {
  const dishWords = new Set(
    [...equipment.pans, ...equipment.aliases].flatMap((phrase) =>
      phrase.split(" "),
    ),
  );
  const stems = new Set(
    (equipment.twists ?? [])
      .flatMap((twist) => twist.split(" "))
      .filter((word) => !dishWords.has(word))
      .map((word) => word.slice(0, 4)),
  );
  if (stems.size === 0) return false;
  return (setText(name).match(/[a-z0-9'-]+/g) ?? []).some(
    (word) => word.length >= 4 && stems.has(word.slice(0, 4)),
  );
}

/**
 * Whether a text names the equipment or its dish (62j review): a pan
 * ("takoyaki pan") or a dish's name, whole words — "Takoyaki Pan Brownie
 * Bites", "Chocolate Aebleskivers". A page that names neither is no use of
 * the pan the code can see.
 */
export function namesEquipment(text: string, equipment: Equipment): boolean {
  return (
    wholeWordRows(
      [{ slug: "", name: text }],
      [...equipment.pans, ...equipment.aliases],
    ).length > 0
  );
}

/**
 * 65g review: whether a text names the equipment, its dish, or another dish
 * made in it (63c's `others`: "paniyaram", "poffertjes", "aebleskiver" for
 * a takoyaki pan) or that dish's own pan ("aebleskiver pan") — every use
 * of the pan the run searched for, so a "Danish Aebleskiver" found by a
 * takoyaki ask's "aebleskiver recipe" search is a use of the takoyaki pan.
 */
export function namesEquipmentUse(text: string, equipment: Equipment): boolean {
  const others = equipment.others ?? [];
  const terms = [
    ...equipment.pans,
    ...equipment.aliases,
    ...others.flatMap((other) => DISH_ALIASES[other] ?? [other]),
    ...KNOWN_EQUIPMENT.filter(
      (known) => !!known.dish && others.includes(known.dish),
    ).flatMap((known) => known.names),
  ];
  return (
    wholeWordRows([{ slug: "", name: text }], [...new Set(terms)]).length > 0
  );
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
 * Words of a subject that say what meal or kind of thing it is, never the
 * food (63b, F4): "salmon or white fish dinner" found New England Boiled
 * Dinner and two dinner rolls.
 */
const NOT_THE_FOOD_WORDS = new Set(
  (
    "dinner dinners lunch lunches supper suppers meal meals breakfast " +
    "breakfasts brunch brunches weeknight weeknights night nights dish " +
    "dishes thing things idea ideas main mains course courses entree " +
    "entrees side sides food foods recipe recipes use uses"
  ).split(" "),
);

/** Where a subject's dish ends: "chicken with rice", "soup for a crowd". */
const HEAD_ENDS = new Set(
  "with without in on for from using that which made cooked over".split(" "),
);

/**
 * Words beside a food's name that make it another food, or no food of the
 * dish at all (63b, F4): "vanilla bean" and "green beans" are no beans,
 * "fish sauce" no fish, "chicken stock" no chicken. Keyed by the food's
 * singular; "*" is every food's.
 */
const NOT_THIS_FOOD: Readonly<
  Record<string, { before?: readonly string[]; after?: readonly string[] }>
> = {
  "*": {
    /* 53g's `DERIVED_WORDS` (online.ts) and "flakes", "paste": what is
     * made from a food is not the food ("chili powder", "rice vinegar").
     * Without its "chips" and "crisps": chocolate chip cookies are
     * chocolate. */
    after: [
      "stock",
      "stocks",
      "broth",
      "broths",
      "bouillon",
      "base",
      "seasoning",
      "extract",
      "flavoring",
      "flavouring",
      "starch",
      "flour",
      "vinegar",
      "sauce",
      "sauces",
      "powder",
      "oil",
      "syrup",
      "flakes",
      "paste",
    ],
  },
  /* "Black pepper" is no pepper of "bell peppers" or "stuffed peppers". */
  pepper: { before: ["black", "white", "cayenne", "ground", "lemon", "pink"] },
  bean: {
    before: [
      "vanilla",
      "green",
      "coffee",
      "espresso",
      "cocoa",
      "cacao",
      "jelly",
      "string",
      "wax",
      "snap",
      "tonka",
      "locust",
    ],
    after: ["sprout", "sprouts", "curd", "thread", "threads", "paste"],
  },
  oyster: {
    after: ["sauce", "sauces", "cracker", "crackers", "mushroom", "mushrooms"],
  },
  turkey: { after: ["bacon"] },
  egg: { after: ["noodle", "noodles", "roll", "rolls", "wash"] },
};

/** One food a subject names: its head word and the words before it. */
export interface YoursFood {
  /** The food itself: "fish" of "white fish", "turkey" of "ground turkey". */
  head: string;
  /** The words that narrow it, never matched alone: "white", "ground". */
  modifiers: string[];
  /**
   * 63b review: with two alternatives of one food ("black beans or white
   * beans"), each one's narrowing words; `modifiers` is then all of them.
   */
  kinds?: string[][];
}

/** A known equipment name's words in `words` from `at`, or 0. */
function equipmentNameAt(words: readonly string[], at: number): number {
  for (let length = Math.min(4, words.length - at); length >= 2; length--) {
    const phrase = words.slice(at, at + length);
    const name = [...phrase.slice(0, -1), singularHead(phrase.at(-1)!)].join(
      " ",
    );
    if (KNOWN_BY_NAME.has(name)) return length;
  }
  return 0;
}

/**
 * The foods a subject names (63b, F4), one for each alternative ("salmon or
 * white fish dinner" → salmon; fish, narrowed by "white"): meal words
 * (`NOT_THE_FOOD_WORDS`) and what follows the dish ("with rice") left out,
 * and of a known piece of equipment only what it is named for ("takoyaki"
 * of "takoyaki pan dishes"; nothing of "sheet pan"). Empty when the subject
 * names no food ("weeknight dinners").
 */
export function yoursFoods(subject: string): YoursFood[] {
  const out: YoursFood[] = [];
  /** A run of words as a food: equipment and meal words left out. */
  const foodOf = (words: readonly string[]): string[] => {
    const kept: string[] = [];
    for (let at = 0; at < words.length; at++) {
      const length = equipmentNameAt(words, at);
      if (length > 0) {
        /* "takoyaki pan" → "takoyaki"; "sheet pan", "slow cooker" → none. */
        const named = words.slice(at, at + length);
        const name = [...named.slice(0, -1), singularHead(named.at(-1)!)].join(
          " ",
        );
        const dish = KNOWN_BY_NAME.get(name)?.dish;
        if (dish && named.includes(dish)) kept.push(dish);
        at += length - 1;
        continue;
      }
      kept.push(words[at]);
    }
    return kept.filter(
      (word) => !NOT_THE_FOOD_WORDS.has(word) && nameWords(word).length > 0,
    );
  };
  for (const part of setText(subject).split(/\s*(?:\bor\b|[,;])\s*/)) {
    /* The dish comes first ("chicken with rice"); when what comes first is
     * no food ("dinners with leafy greens"), what follows is. */
    const runs: string[][] = [[]];
    for (const word of part.match(/[a-z0-9'-]+/g) ?? []) {
      if (HEAD_ENDS.has(word)) runs.push([]);
      else runs.at(-1)!.push(word);
    }
    const food = runs.map(foodOf).find((words) => words.length > 0);
    const head = food?.at(-1);
    if (!food || !head) continue;
    const modifiers = food.slice(0, -1);
    /* 63b review: "black beans or white beans", "bean or beans" are one
     * food, each alternative a kind of it. */
    const same = out.find((each) => foodKey(each.head) === foodKey(head));
    if (same) {
      same.kinds = [...(same.kinds ?? [same.modifiers]), modifiers];
      same.modifiers = [...new Set(same.kinds.flat())];
      continue;
    }
    out.push({ head, modifiers });
  }
  return out;
}

/**
 * The "already have" search (62j): its query, and the terms a row it finds
 * must name as whole words (`wholeWordRows`, `yoursRows`). An equipment ask
 * whose pan is named for a dish searches the dish and its other names
 * ("takoyaki aebleskiver ebelskiver ebleskiver pancake puffs"; each name a
 * term, "pancake puffs" as a phrase), never "pan", "pot", "iron" or "maker".
 *
 * 63b (F4): any other ask searches the foods its subject names
 * (`yoursFoods`) — each food's head a term ("fish", "turkey", "beans"),
 * never a meal word ("dinner"), an equipment word ("pan" of "takoyaki pan
 * dishes") or a word that only narrows the food ("white", "ground"). A
 * subject that names no food keeps its words, as before.
 */
export function yoursQuery(
  subject: string,
  equipment?: Equipment,
): { query: string; terms: string[]; foods?: YoursFood[] } {
  if (equipment && equipment.aliases.length > 0) {
    return {
      query: equipment.aliases.join(" "),
      terms: [...equipment.aliases],
    };
  }
  const foods = yoursFoods(subject);
  if (foods.length === 0) {
    return {
      query: subject,
      terms: setText(subject).match(/[a-z0-9'-]+/g) ?? [],
    };
  }
  return {
    query: [
      ...new Set(foods.flatMap((food) => [...food.modifiers, food.head])),
    ].join(" "),
    terms: foods.map((food) => food.head),
    foods,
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

/**
 * A word's forms to match (62j review): itself, its singulars ("croquettes"
 * → "croquette", "peaches" → "peach", "berries" → "berry") and each one's
 * plurals, so "croquettes" finds "Turkey Croquette" and "pan" never finds
 * "panna".
 */
export function wordForms(word: string): string {
  const bases = new Set([word]);
  if (/s$/.test(word) && word.length - 1 >= 3) bases.add(word.slice(0, -1));
  if (/es$/.test(word) && word.length - 2 >= 3) bases.add(word.slice(0, -2));
  if (/ies$/.test(word) && word.length - 3 >= 2) {
    bases.add(`${word.slice(0, -3)}y`);
  }
  const forms = new Set<string>();
  for (const base of bases) {
    forms.add(base);
    forms.add(`${base}s`);
    forms.add(`${base}es`);
    if (/[^aeiou]y$/.test(base)) forms.add(`${base.slice(0, -1)}ies`);
  }
  return `(?:${[...forms]
    .sort((a, b) => b.length - a.length)
    .map((form) => form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")})`;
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

/** A word's singular, for `NOT_THIS_FOOD`'s keys ("beans" → "bean"). */
function foodKey(word: string): string {
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  if (/(?:ss|sh|ch|x)es$/.test(word)) return word.slice(0, -2);
  if (/[^s]s$/.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}

/**
 * Whether `field` names `food` as the food (63b, F4): its head as a whole
 * word (a plural counting, `wordForms`), not in a compound that is another
 * thing (`NOT_THIS_FOOD`: "vanilla bean", "green beans", "fish sauce",
 * "chicken broth") — unless the subject itself says the compound ("green
 * beans" asks for green beans).
 */
function namesFood(field: string, food: YoursFood): boolean {
  const key = foodKey(food.head);
  const own = new Set(food.modifiers);
  const before = (NOT_THIS_FOOD[key]?.before ?? []).filter(
    (word) => !own.has(word),
  );
  const after = [
    ...(NOT_THIS_FOOD["*"].after ?? []),
    ...(NOT_THIS_FOOD[key]?.after ?? []),
  ];
  const pattern = new RegExp(
    `(?<![a-z0-9])${wordForms(food.head)}(?![a-z0-9])`,
    "g",
  );
  for (const match of field.matchAll(pattern)) {
    const at = match.index ?? 0;
    const prior = field.slice(0, at).match(/[a-z0-9']+(?=[\s-]*$)/)?.[0];
    const next = field
      .slice(at + match[0].length)
      .match(/^[\s-]*([a-z0-9']+)/)?.[1];
    if (prior && before.includes(prior)) continue;
    if (next && after.includes(next)) continue;
    return true;
  }
  return false;
}

/**
 * The rows of the "already have" search that are the ask's food (63b, F4):
 * with `foods` (`yoursQuery`), a row names one of them as the food
 * (`namesFood`) in its name, a tag, its description or an ingredient line —
 * and the rows that also name every word that narrows it ("ground" of
 * "ground turkey", "white" of "white fish") come first, the search's order
 * kept among equals. Without `foods` (an equipment ask, a subject that names
 * no food), 62j's whole words (`wholeWordRows`).
 */
export function yoursRows<T extends YoursRow>(
  rows: readonly T[],
  mine: { terms: readonly string[]; foods?: readonly YoursFood[] },
): T[] {
  const foods = mine.foods;
  if (!foods || foods.length === 0) return wholeWordRows(rows, mine.terms);
  const ranked = rows.flatMap((row, index) => {
    const fields = [
      row.name,
      ...(row.tags ?? []),
      row.description ?? "",
      ...(row.ingredients ?? []),
    ].map((field) => setText(field));
    const named = foods.filter((food) =>
      fields.some((field) => namesFood(field, food)),
    );
    if (named.length === 0) return [];
    const whole = named.some((food) =>
      (food.kinds ?? [food.modifiers]).some((kind) =>
        kind.every((word) => {
          const pattern = new RegExp(
            `(?<![a-z0-9])${wordForms(word)}(?![a-z0-9])`,
          );
          return fields.some((field) => pattern.test(field));
        }),
      ),
    );
    return [{ row, index, whole }];
  });
  return ranked
    .sort((a, b) => Number(b.whole) - Number(a.whole) || a.index - b.index)
    .map(({ row }) => row);
}
