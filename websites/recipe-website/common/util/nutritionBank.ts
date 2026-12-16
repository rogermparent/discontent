/**
 * The nutrition bank (58a, D5–D7): nutrients in 100 g of an ingredient,
 * and what one of it weighs, by name.
 *
 * - **The seed is built in** (D5): USDA FoodData Central's SR Legacy
 *   (public domain), written by `editor/scripts/build-nutrition-seed.ts`
 *   into `nutritionSeed.json` from the curated map in
 *   `nutritionSeedMap.ts`. Each food is there once; each key points at
 *   one. It shows as "Built in".
 * - **A person's entries** live in the content repo,
 *   `conversions/nutrition.json` (`{"entries": [{key, name, per100g,
 *   each?, from, updatedAt?}]}`), one commit a change
 *   (`controller/curation/conversions.ts`). An entry whose key the seed
 *   has overrides it ("Changed"); Reset deletes it. Written only by a
 *   click (D6, D12).
 * - **What plain names mean** (59a): the same file's `defaults`
 *   (`{"butter": "unsalted"}`), a person's choice of kind for "butter",
 *   "milk", "ground beef"… (`nutritionPlainNames.ts`), laid over the seed
 *   before their entries; a line that names its kind ("2% milk") is that
 *   kind whatever the choice.
 * - **A kind's own weights** (60c, Roger's a03): the same file's `weights`
 *   (`{"chicken breast/with skin": {"each": {"breast": 200}}}`), what one
 *   piece of that kind or a cup of it weighs, the person's. Used when the
 *   kind is counted — chosen, or named on the line — over the plain
 *   name's (59a Da2 stays the default: none set, nothing moves).
 * - **Keyed as the grams bank is** (`gramsKeyOf`), so one key reaches a
 *   line's grams and its nutrients. A line whose exact key the bank lacks
 *   is tried without its preparation words and then without a leading
 *   colour or size word ("a sweet onion" is onion), and the match
 *   says it was loose (58a Da3).
 * - **Checked in code** (D7, `checkNutrients`): every value in range and
 *   non-negative, at most 900 kcal a 100 g, saturated fat within fat,
 *   sugars and fibre within carbohydrate, and the energy within 20% of
 *   what the macros give (4 / 4 / 9, fibre at 2 and alcohol at 7, the
 *   label convention).
 *
 * Pure, and safe in the browser — but the seed is ~100 KB of JSON, so a
 * client component should be handed what it shows, not this module (the
 * recipe page computes nutrition on the server, as grams).
 */
import { fold } from "./fold";
import { GRAMS_PER_CUP_MAX, GRAMS_PER_CUP_MIN, gramsKeyOf } from "./gramsBank";
import { shoppingNameOf } from "./shoppingView";
import seedJson from "./nutritionSeed.json";
import {
  PLAIN_NAMES,
  chosenOption,
  namedOption,
  plainNameById,
  plainNameForWords,
  plainNameOfKey,
  plainOptionOf,
  readNutritionDefaults,
  type NutritionDefaults,
  type PlainName,
  type PlainNameOption,
} from "./nutritionPlainNames";

export type { NutritionDefaults } from "./nutritionPlainNames";

/** Where the bank lives, relative to the content directory. */
export const NUTRITION_BANK_FILE = "conversions/nutrition.json";

/** The full label's nutrients (D2), less added sugars (worked out per recipe). */
export const NUTRIENTS = [
  "kcal",
  "fat",
  "satFat",
  "cholesterol",
  "sodium",
  "carbs",
  "fiber",
  "sugars",
  "protein",
  "potassium",
  "calcium",
  "iron",
] as const;

export type Nutrient = (typeof NUTRIENTS)[number];

export const NUTRIENT_UNITS: Readonly<Record<Nutrient, "kcal" | "g" | "mg">> = {
  kcal: "kcal",
  fat: "g",
  satFat: "g",
  cholesterol: "mg",
  sodium: "mg",
  carbs: "g",
  fiber: "g",
  sugars: "g",
  protein: "g",
  potassium: "mg",
  calcium: "mg",
  iron: "mg",
};

export const NUTRIENT_LABELS: Readonly<Record<Nutrient, string>> = {
  kcal: "Calories",
  fat: "Fat",
  satFat: "Saturated fat",
  cholesterol: "Cholesterol",
  sodium: "Sodium",
  carbs: "Carbohydrate",
  fiber: "Fiber",
  sugars: "Total sugars",
  protein: "Protein",
  potassium: "Potassium",
  calcium: "Calcium",
  iron: "Iron",
};

/**
 * The most 100 g of anything holds of each (D7's ranges): kcal at 900
 * (pure fat is 884–902), sodium past table salt's 38,758 mg, potassium
 * past cream of tartar's 16,500 mg, calcium past baking powder's 5,900 mg,
 * iron past dried thyme's 124 mg. Sugars and fibre may pass the
 * carbohydrate by half a gram: USDA's milk does (carbohydrate is "by
 * difference").
 */
export const NUTRIENT_MAX: Readonly<Record<Nutrient, number>> = {
  kcal: 900,
  fat: 100,
  satFat: 100,
  cholesterol: 3500,
  sodium: 40000,
  carbs: 100,
  fiber: 100,
  sugars: 100,
  protein: 100,
  potassium: 20000,
  calcium: 8000,
  iron: 150,
};

/** Nutrients in 100 g. `alcohol` (g) only where there is some: it carries energy. */
export type Per100g = Record<Nutrient, number> & { alcohol?: number };

/** What one of a counted thing weighs, by size or unit word: `{large: 50, medium: 44}`. */
export type EachGrams = Readonly<Record<string, number>>;

/** The most one piece may weigh: a whole turkey is under this. */
export const EACH_MAX_GRAMS = 10_000;

/** A name, as typed into the bank: at most this many characters. */
export const NUTRITION_NAME_MAX = 80;

/** Where a person's entry came from: USDA's row, their own numbers, or the model (≈ until kept). */
export type NutritionFrom = `usda:${string}` | "you" | "model";

/** One of a person's entries. */
export interface NutritionBankEntry {
  /** `gramsKeyOf(name)`. */
  key: string;
  name: string;
  per100g: Per100g;
  each?: EachGrams;
  from: NutritionFrom;
  /** ISO time of the last change. */
  updatedAt?: string;
}

/** 60c: a kind's own weights, the person's: one piece by word (a size, for eggs), and a cup. */
export interface KindWeights {
  each?: EachGrams;
  cup?: number;
}

/** 60c: the bank file's `weights`, keyed `"<plain name>/<kind>"` (`kindWeightKey`). */
export type NutritionKindWeights = Readonly<Record<string, KindWeights>>;

/** `conversions/nutrition.json`. */
export interface NutritionBankFile {
  entries: NutritionBankEntry[];
  /** 59a: what plain names mean, where it isn't the built-in (`nutritionPlainNames.ts`). */
  defaults?: Record<string, string>;
  /** 60c: a kind's own weights, where the person set some. */
  weights?: Record<string, KindWeights>;
}

/** The bank as a reader lays it over the seed: a person's entries, their plain-name choices and kinds' weights. */
export interface NutritionBank {
  entries: readonly NutritionBankEntry[];
  defaults?: NutritionDefaults;
  /** 60c: absent when none are set. */
  weights?: NutritionKindWeights;
}

/** One food of the built-in seed. */
export interface SeedFoodFacts {
  /** USDA's description, or the mix's name. */
  name: string;
  /** SR Legacy's id; absent on a mix. */
  fdcId?: number;
  /** A mix's rows, by weight. */
  mix?: readonly (readonly [number, number])[];
  per100g: Per100g;
  each?: EachGrams;
  /** The size a count without one means, when not medium: eggs are large (Da7). */
  usual?: string;
  /** USDA's grams in a US cup, when it gives one (a volume line's fallback). */
  cup?: number;
  /** Nutrients USDA leaves blank for this food: counted as 0. */
  none?: readonly Nutrient[];
  note?: string;
}

/** `nutritionSeed.json`. */
export interface NutritionSeedFile {
  source: string;
  foods: Readonly<Record<string, SeedFoodFacts>>;
  keys: Readonly<Record<string, string>>;
}

export const NUTRITION_SEED = seedJson as unknown as NutritionSeedFile;

/** The seed's food for a key, if it has one. */
export function builtInNutritionOf(key: string): SeedFoodFacts | undefined {
  const id = Object.hasOwn(NUTRITION_SEED.keys, key)
    ? NUTRITION_SEED.keys[key]
    : undefined;
  return id === undefined ? undefined : NUTRITION_SEED.foods[id];
}

/** One key's facts, and where they come from. */
export interface NutritionFacts {
  name: string;
  per100g: Per100g;
  each?: EachGrams;
  /** The size a count without one means, when not medium (Da7). */
  usual?: string;
  /** USDA's grams in a cup (the seed's only). */
  cup?: number;
  /** "built-in" (the seed), "yours" (a person's own), "changed" (yours over the seed). */
  origin: "built-in" | "yours" | "changed";
  /** "usda:173430", "usda:mix", "you", "model". */
  from: string;
  /** The seed's values under a change. */
  builtIn?: Per100g;
  none?: readonly Nutrient[];
  note?: string;
  /**
   * 59a: a plain name ("butter") and the kind it was counted as — the
   * built-in one or a person's choice (`yours`) — or a kind the line names
   * itself ("2% milk", `named`).
   */
  plain?: { name: string; option: string; yours: boolean; named?: boolean };
  /**
   * 60c: the person's weights for this plain name's kinds, by kind id —
   * only when some are set — so a line naming another kind finds its own.
   */
  kinds?: Readonly<Record<string, KindWeights>>;
  /** 60c: which of `each` (its words) and `cup` are the person's own for the kind counted. */
  yourWeights?: { each?: readonly string[]; cup?: boolean };
}

export type NutritionTable = ReadonlyMap<string, NutritionFacts>;

function seedFacts(food: SeedFoodFacts): NutritionFacts {
  return {
    name: food.name,
    per100g: food.per100g,
    ...(food.each ? { each: food.each } : {}),
    ...(food.usual ? { usual: food.usual } : {}),
    ...(food.cup ? { cup: food.cup } : {}),
    origin: "built-in",
    from: food.fdcId ? `usda:${food.fdcId}` : "usda:mix",
    ...(food.none?.length ? { none: food.none } : {}),
    ...(food.note ? { note: food.note } : {}),
  };
}

/**
 * A plain name's facts as `option` (59a): a food option's nutrients per
 * 100 g with the plain name's own piece and cup weights (a chicken breast
 * weighs the same either way; the option's own when the plain name has
 * none) and USDA's own for the kind over them where it states one (65d,
 * `KIND_WEIGHTS_USDA`: a skin-on thigh is 193 g), or a size option's usual size — a white's or yolk's weight scaled
 * by the whole egg's when USDA gives it only one size.
 */
function optionFacts(
  base: NutritionFacts,
  name: PlainName,
  option: PlainNameOption,
  plain: NonNullable<NutritionFacts["plain"]>,
  /** The line naming the kind (`named`); none when the kind is chosen. */
  text?: string,
): NutritionFacts {
  if (option.size) {
    const size = option.size;
    let each = base.each;
    const from = base.usual;
    if (each && !each[size] && from && each[from]) {
      const whole = builtInNutritionOf(name.keys[0])?.each;
      const ratio =
        whole?.[size] && whole[from] ? whole[size] / whole[from] : undefined;
      if (ratio) {
        each = { ...each, [size]: Math.round(each[from] * ratio * 10) / 10 };
      }
    }
    return { ...base, ...(each ? { each } : {}), usual: size, plain };
  }
  const food =
    option.fdcId === undefined
      ? undefined
      : NUTRITION_SEED.foods[String(option.fdcId)];
  if (!food) return { ...base, plain };
  const facts = seedFacts(food);
  return withUsdaKindWeights(
    {
      ...facts,
      ...(base.each
        ? { each: base.each, ...(base.usual ? { usual: base.usual } : {}) }
        : {}),
      ...(base.cup ? { cup: base.cup } : {}),
      plain,
    },
    name,
    option,
    text,
  );
}

// --- USDA's own weights for a kind (65d) -------------------------------------

/** One kind's built-in weights from USDA, and where SR Legacy states them. */
export interface UsdaKindWeights extends KindWeights {
  /** The SR Legacy row and portion, as Settings says it. */
  usda: string;
  /**
   * 65d review: the words USDA's row is for, where the kind's own words
   * cover more — the yellow kind takes "orange" too (58a), but SR Legacy
   * 169383 weighs a yellow pepper only. A line or key naming the kind by
   * other words keeps its row's own weights.
   */
  words?: RegExp;
}

/**
 * 65d (Roger on 60's c01, "Ship USDA's weights as built-ins"): a kind whose
 * own SR Legacy row states a piece or a cup weight that differs from the
 * plain name's — for a word the plain name is weighed by — counts by
 * USDA's figure, for everyone, wherever that kind is counted (chosen in
 * Settings, or named on the line). A person's own weight for the kind
 * still wins (60c), word by word. Taken from the seed's rows (58a's
 * `food_portion.csv`), never estimated:
 *
 * - **Pieces**: a skin-on chicken thigh ("thigh with skin", 193 g, where a
 *   plain thigh counts the skinless 149 g); a skin-on half breast ("½
 *   breast, bone removed", 145 g — a recipe's "breast" is a half, as the
 *   plain name's 174 g is); a large yellow bell pepper ("pepper, large",
 *   186 g, where red's large is 164 g). The seed row of the skin-on breast
 *   says 174 g: its builder took USDA's first breast portion, a half "yield
 *   from 1 lb ready-to-cook chicken" (87 g ×2); 145 g is the row's own
 *   bone-removed half.
 * - **Cups**: skim milk 245 g (whole 244 g), half-and-half 242 g (heavy
 *   240 g), low fat cream cheese 240 g and fat free 288 g (USDA's 18 g
 *   tablespoon × 16, the seed's rule; regular 232 g). A built-in cup is
 *   the seed's cup for the kind: a volume line's fallback after the grams
 *   bank, as every seed cup is — only a cup of the person's beats the grams
 *   bank (60c Dc2).
 *
 * Left out: a kind whose row gives the same weight (2% and 1% milk,
 * unsalted butter, the yogurts' 170 g container); a word the plain name is
 * not weighed by (green and yellow peppers' strips); a kind whose plain
 * name has no weight of its own, which already counts its row's
 * (bittersweet and dark chocolate's bars, the Greek yogurts' and ground
 * turkeys' pieces); and milk chocolate's 168 g "cup chips" against
 * semisweet's 182 g "cup large chips" — a chip size, not a kind (USDA's
 * semisweet "cup chips" is 168 g too).
 */
export const KIND_WEIGHTS_USDA: Readonly<Record<string, UsdaKindWeights>> = {
  "chicken thigh/with skin": {
    each: { thigh: 193 },
    usda: "SR Legacy 172385, 1 thigh with skin",
  },
  "chicken breast/with skin": {
    each: { breast: 145 },
    usda: "SR Legacy 171474, ½ breast, bone removed",
  },
  "bell pepper/yellow": {
    each: { large: 186 },
    usda: "SR Legacy 169383, 1 pepper, large (a yellow one)",
    words: /\byellow\b/,
  },
  "milk/skim": { cup: 245, usda: "SR Legacy 171269, 1 cup" },
  "cream/half-and-half": { cup: 242, usda: "SR Legacy 171255, 1 cup" },
  "cream cheese/low fat": { cup: 240, usda: "SR Legacy 169079, 1 cup" },
  "cream cheese/fat free": {
    cup: 288,
    usda: "SR Legacy 172207, 1 tbsp (18 g) × 16",
  },
};

/** USDA's own weights for a kind (`KIND_WEIGHTS_USDA`), if it has any. */
export function usdaKindWeights(
  name: string,
  option: string,
): UsdaKindWeights | undefined {
  const key = kindWeightKey(name, option);
  return Object.hasOwn(KIND_WEIGHTS_USDA, key)
    ? KIND_WEIGHTS_USDA[key]
    : undefined;
}

/** `facts`, counted as a food kind, with USDA's own weights for it over the plain name's. */
function withUsdaKindWeights(
  facts: NutritionFacts,
  name: PlainName,
  option: PlainNameOption,
  /** The line or key that names the kind; none: the kind is chosen, not named. */
  text?: string,
): NutritionFacts {
  const usda = usdaKindWeights(name.id, option.id);
  if (!usda) return facts;
  if (usda.words && text !== undefined && !usda.words.test(text)) return facts;
  return {
    ...facts,
    ...(usda.each ? { each: { ...(facts.each ?? {}), ...usda.each } } : {}),
    ...(usda.cup !== undefined ? { cup: usda.cup } : {}),
  };
}

// --- a kind's own weights (60c) ----------------------------------------------

/** The bank file's key for a kind's weights: "chicken breast/with skin", "ground beef/85/15". */
export function kindWeightKey(name: string, option: string): string {
  return `${name}/${option}`;
}

/**
 * The plain name and kind a `weights` key names, if both are known. A
 * plain name never holds a "/", so the first one splits it ("ground
 * beef/85/15").
 */
export function kindOfWeightKey(
  key: string,
): { name: PlainName; option: PlainNameOption } | undefined {
  const slash = key.indexOf("/");
  if (slash <= 0) return undefined;
  const name = plainNameById(key.slice(0, slash));
  const option = name ? plainOptionOf(name, key.slice(slash + 1)) : undefined;
  return name && option ? { name, option } : undefined;
}

/** "with skin chicken breast", "skim milk", "medium egg": a kind, as a sentence says it. */
export function kindText(name: PlainName, option: PlainNameOption): string {
  return `${option.label.toLowerCase()} ${name.id}`;
}

/**
 * What one of a kind and a cup of it weigh before the person's own (59a
 * Da2): a size option's whole egg of that size; a food option's piece
 * and cup weights are the plain name's, or its own row's where the plain
 * name has none — with USDA's own for the kind over them (65d,
 * `KIND_WEIGHTS_USDA`). Seed only.
 */
export function kindWeightsBuiltIn(
  name: PlainName,
  option: PlainNameOption,
): { each?: EachGrams; cup?: number } {
  const base = builtInNutritionOf(name.keys[0]);
  if (option.size) {
    const grams = base?.each?.[option.size];
    return grams ? { each: { [option.size]: grams } } : {};
  }
  const own =
    option.fdcId === undefined
      ? undefined
      : NUTRITION_SEED.foods[String(option.fdcId)];
  const usda = usdaKindWeights(name.id, option.id);
  const plainEach = base?.each ?? own?.each;
  const each = usda?.each ? { ...(plainEach ?? {}), ...usda.each } : plainEach;
  const cup = usda?.cup ?? base?.cup ?? own?.cup;
  return {
    ...(each ? { each } : {}),
    ...(cup ? { cup } : {}),
  };
}

/** The words one piece of a kind may be weighed by: its size (eggs), else its piece words today. */
export function kindPieceWords(
  name: PlainName,
  option: PlainNameOption,
): string[] {
  if (option.size) return [option.size];
  return Object.keys(kindWeightsBuiltIn(name, option).each ?? {});
}

/** Whether a kind takes a cup weight: a food kind does, a size (eggs) doesn't. */
export function kindTakesCup(option: PlainNameOption): boolean {
  return !option.size;
}

const listText = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;

/**
 * A kind's weights, checked (60c): pieces by the words the kind is
 * weighed by, each within `checkEach`'s bounds (0–10 kg); a cup within
 * the grams bank's (1–1,000 g); no cup on a size. Throws what is wrong;
 * `{}` is none.
 */
export function checkKindWeights(
  name: PlainName,
  option: PlainNameOption,
  raw: unknown,
): KindWeights {
  const kind = kindText(name, option);
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`the weights for ${kind} are not a piece and a cup`);
  }
  const { each: rawEach, cup, ...rest } = raw as Record<string, unknown>;
  if (Object.keys(rest).length) {
    throw new Error(`${kind} takes a piece's weight and a cup's, nothing else`);
  }
  const each = checkEach(rawEach);
  if (each) {
    const words = kindPieceWords(name, option);
    for (const word of Object.keys(each)) {
      if (words.includes(word)) continue;
      throw new Error(
        words.length
          ? `${kind} is weighed by the ${listText(words)}, not “${word}”`
          : `${kind} has no piece weight to change`,
      );
    }
  }
  if (cup !== undefined) {
    if (!kindTakesCup(option)) {
      throw new Error(
        `${kind} is a size: it takes one egg's weight, not a cup's`,
      );
    }
    if (
      typeof cup !== "number" ||
      !Number.isFinite(cup) ||
      cup < GRAMS_PER_CUP_MIN ||
      cup > GRAMS_PER_CUP_MAX
    ) {
      throw new Error(
        `a cup of ${kind} must weigh ${GRAMS_PER_CUP_MIN}–${GRAMS_PER_CUP_MAX.toLocaleString("en-US")} g`,
      );
    }
  }
  return {
    ...(each ? { each } : {}),
    ...(typeof cup === "number" ? { cup: round(cup, 1) } : {}),
  };
}

/**
 * A stored `weights` value, checked: the good kinds' weights (an empty one
 * says nothing and is dropped) and how many were bad (an unknown plain
 * name or kind, a word the kind isn't weighed by, a weight out of bounds).
 */
export function readKindWeights(raw: unknown): {
  weights: Record<string, KindWeights>;
  bad: number;
} {
  const weights: Record<string, KindWeights> = {};
  if (raw === undefined) return { weights, bad: 0 };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { weights, bad: 1 };
  }
  let bad = 0;
  for (const [key, value] of Object.entries(raw)) {
    const kind = kindOfWeightKey(key);
    if (!kind) {
      bad++;
      continue;
    }
    try {
      const checked = checkKindWeights(kind.name, kind.option, value);
      if (checked.each || checked.cup !== undefined) {
        weights[kindWeightKey(kind.name.id, kind.option.id)] = checked;
      }
    } catch {
      bad++;
    }
  }
  return { weights, bad };
}

let kindKeyCache: Map<string, readonly string[]> | undefined;

/**
 * The seed's own keys for a food kind ("skim milk", "nonfat milk",
 * "yellow bell pepper", "light cream"): keys on the kind's row that name
 * the kind — by its words, or by its label where it has none (cream's
 * kinds) — so "1 cup skim milk", which keys as `skim milk`, takes skim's
 * weights too. A stand-in on the same row ("poblano pepper" on green,
 * "creme fraiche" on heavy cream) names no kind and is left alone. The
 * plain name's own keys and word keys are not among them.
 */
export function kindKeysOf(
  name: PlainName,
  option: PlainNameOption,
): readonly string[] {
  if (option.fdcId === undefined) return [];
  kindKeyCache ??= new Map();
  const cacheKey = kindWeightKey(name.id, option.id);
  const cached = kindKeyCache.get(cacheKey);
  if (cached) return cached;
  const own = new Set([...name.keys, ...(name.wordKeys ?? [])]);
  const label = option.label.toLowerCase().replace(/-/g, " ");
  const keys = Object.entries(NUTRITION_SEED.keys)
    .filter(
      ([key, id]) =>
        id === String(option.fdcId) &&
        !own.has(key) &&
        (option.words
          ? namedOption(name, key)?.id === option.id
          : ` ${key} `.includes(` ${label} `)),
    )
    .map(([key]) => key)
    .sort();
  kindKeyCache.set(cacheKey, keys);
  return keys;
}

/** A plain name's kinds that have weights of the person's, by kind id; none when none. */
function kindsOf(
  name: PlainName,
  weights: NutritionKindWeights,
): Record<string, KindWeights> | undefined {
  const kinds: Record<string, KindWeights> = {};
  for (const option of name.options) {
    const key = kindWeightKey(name.id, option.id);
    if (Object.hasOwn(weights, key)) kinds[option.id] = weights[key];
  }
  return Object.keys(kinds).length ? kinds : undefined;
}

/**
 * `facts` (a plain name's key, counted as `option`) with the person's
 * weights for it (60c), from `facts.kinds`:
 *
 * - a food kind's pieces and cup go over the plain name's, word by word;
 * - a size (eggs, Da3) is every size's own, whatever the choice, as a
 *   line's size word may name any: a whole egg's key takes the weight, a
 *   yolk's or white's (USDA gives them only large) is its large weight
 *   scaled by yours over USDA's large egg — replacing Da3's scaled weight
 *   for that size only.
 */
function withKindWeights(
  facts: NutritionFacts,
  name: PlainName,
  option: PlainNameOption,
  key: string,
): NutritionFacts {
  const kinds = facts.kinds;
  if (!kinds) return facts;
  if (name.options.some((each) => each.size)) {
    const own = builtInNutritionOf(key);
    const egg = builtInNutritionOf(name.keys[0]);
    const whole = egg?.each;
    /* "egg", "egg wash": the whole egg's own row; a yolk or white is a part of one. */
    const part = own !== egg;
    const from = own?.usual ?? "large";
    const each: Record<string, number> = { ...(facts.each ?? {}) };
    const words: string[] = [];
    for (const size of name.options) {
      const grams = size.size ? kinds[size.id]?.each?.[size.size] : undefined;
      if (!size.size || grams === undefined) continue;
      if (!part) {
        each[size.size] = grams;
      } else if (own?.each?.[from] && whole?.[from]) {
        each[size.size] = round((own.each[from] * grams) / whole[from], 1);
      } else {
        continue;
      }
      words.push(size.size);
    }
    return words.length
      ? { ...facts, each, yourWeights: { each: words } }
      : facts;
  }
  const own = kinds[option.id];
  if (!own) return facts;
  return {
    ...facts,
    ...(own.each ? { each: { ...(facts.each ?? {}), ...own.each } } : {}),
    ...(own.cup !== undefined ? { cup: own.cup } : {}),
    yourWeights: {
      ...(own.each ? { each: Object.keys(own.each) } : {}),
      ...(own.cup !== undefined ? { cup: true } : {}),
    },
  };
}

/**
 * The seed, with a person's plain-name choices (59a) and their kinds'
 * weights (60c), then their entries laid over it: an entry of theirs for
 * a plain name's key wins over the choice and the weights.
 */
export function nutritionTableOf(
  entries: readonly NutritionBankEntry[] = [],
  defaults: NutritionDefaults = {},
  weights: NutritionKindWeights = {},
): NutritionTable {
  const table = new Map<string, NutritionFacts>();
  for (const [key, id] of Object.entries(NUTRITION_SEED.keys)) {
    const food = NUTRITION_SEED.foods[id];
    if (food) table.set(key, seedFacts(food));
  }
  for (const name of PLAIN_NAMES) {
    const { option, yours } = chosenOption(name, defaults);
    const plain = { name: name.id, option: option.label, yours };
    const kinds = kindsOf(name, weights);
    for (const key of name.keys) {
      const base = table.get(key);
      if (!base) continue;
      const counted = yours
        ? optionFacts(base, name, option, plain)
        : { ...base, plain };
      table.set(
        key,
        kinds
          ? withKindWeights({ ...counted, kinds }, name, option, key)
          : counted,
      );
    }
    /* 65d review: a kind's own keys ("yellow bell pepper", "skim milk")
     * take USDA's weights for it over their row's, as a line choosing or
     * naming the kind does — the person's (below) over them. */
    for (const kind of name.options) {
      if (!usdaKindWeights(name.id, kind.id)) continue;
      for (const key of kindKeysOf(name, kind)) {
        const facts = table.get(key);
        if (facts) table.set(key, withUsdaKindWeights(facts, name, kind, key));
      }
    }
    if (!kinds) continue;
    /* A word key ("lean ground turkey") is its own row, but a kind it names takes the kind's weights. */
    for (const key of name.wordKeys ?? []) {
      const facts = table.get(key);
      if (facts) table.set(key, { ...facts, kinds });
    }
    /* A kind's own keys ("skim milk") take its weights over their row's. */
    for (const kind of name.options) {
      if (!kinds[kind.id]) continue;
      for (const key of kindKeysOf(name, kind)) {
        const facts = table.get(key);
        if (!facts) continue;
        table.set(key, withKindWeights({ ...facts, kinds }, name, kind, key));
      }
    }
  }
  for (const entry of entries) {
    const seed = builtInNutritionOf(entry.key);
    table.set(entry.key, {
      name: entry.name,
      per100g: entry.per100g,
      /* A person's entry without per-piece weights keeps the seed's. */
      ...(entry.each
        ? { each: entry.each }
        : seed?.each
          ? { each: seed.each, ...(seed.usual ? { usual: seed.usual } : {}) }
          : {}),
      ...(seed?.cup ? { cup: seed.cup } : {}),
      origin: seed ? "changed" : "yours",
      from: entry.from,
      ...(seed ? { builtIn: seed.per100g } : {}),
    });
  }
  return table;
}

/** `nutritionTableOf` for a bank read whole (`readNutritionBankData`): its entries, choices and kinds' weights. */
export function nutritionTableOfBank(bank: NutritionBank): NutritionTable {
  return nutritionTableOf(bank.entries, bank.defaults, bank.weights);
}

/** Leading words that don't change a food's nutrients enough to tell apart. */
const LOOSE_WORDS = new Set([
  "brown",
  "sweet",
  "baby",
  "unsalted",
  "salted",
  "yellow",
  "white",
  "red",
  "green",
  "purple",
  "fresh",
  "organic",
  "large",
  "small",
  "medium",
  "ripe",
  "raw",
  "whole",
  "boneless",
  "skinless",
  "plain",
  "extra",
  "good",
  "quality",
]);

/** A line's facts in the bank, the key that found them, and how close the match was. */
export type NutritionMatch = { key: string; loose: boolean } & NutritionFacts;

/**
 * A line's (or a typed name's) facts (Da3): its grams key, else its
 * shopping name key (no preparation words), else that key less leading
 * colour, size or "fresh" words — "1 sweet onion" is `onion`,
 * `loose`. None when nothing is in the bank.
 */
export function nutritionOf(
  table: NutritionTable,
  text: string,
): NutritionMatch | undefined {
  const exact = gramsKeyOf(text);
  if (exact === undefined) return undefined;
  const found = table.get(exact);
  if (found) return { key: exact, loose: false, ...named(found, exact, text) };
  const base = shoppingNameOf(text).key;
  const tries = [base];
  const words = base.split(" ");
  while (words.length > 1 && LOOSE_WORDS.has(words[0])) {
    words.shift();
    tries.push(words.join(" "));
  }
  for (const key of tries) {
    const facts = key === exact ? undefined : table.get(key);
    if (facts) return { key, loose: true, ...named(facts, key, text) };
  }
  return undefined;
}

/**
 * A plain name's line that names its kind ("2% milk", "skin-on chicken
 * breasts": 59a) counts as that kind, whatever the choice — unless the
 * key is a person's own entry, which always wins. A size is left to the
 * line's own size word (`lineGrams`). The kind's weights are the plain
 * name's (Da2), else its own row's — never the chosen kind's — with the
 * person's own for that kind over them (60c).
 */
function named(
  facts: NutritionFacts,
  key: string,
  text: string,
): NutritionFacts {
  if (facts.origin !== "built-in") return facts;
  const name = plainNameForWords(key);
  if (!name) return facts;
  const option = namedOption(name, text);
  if (!option?.fdcId) return facts;
  const plain = {
    name: name.id,
    option: option.label,
    yours: false,
    named: true,
  };
  /* Already that row: the choice, or a word key's own ("lean ground turkey" named 93%). */
  if (facts.from === `usda:${option.fdcId}`) {
    /* 65d review: USDA's weights for the kind named, the person's over them. */
    const usda = withUsdaKindWeights(facts, name, option, text);
    if (plainNameOfKey(key)) {
      return usda === facts || !facts.kinds
        ? { ...usda, plain }
        : { ...withKindWeights(usda, name, option, key), plain };
    }
    return withKindWeights(usda, name, option, key);
  }
  /* From the key's own seed row, so the chosen kind's weights stay behind. */
  const seed = builtInNutritionOf(key);
  const counted = optionFacts(
    seed ? seedFacts(seed) : facts,
    name,
    option,
    plain,
    text,
  );
  return facts.kinds
    ? withKindWeights({ ...counted, kinds: facts.kinds }, name, option, key)
    : counted;
}

// --- the checks (D7) -------------------------------------------------------

/**
 * The energy the macros give, as a label works it out: protein and
 * digestible carbohydrate at 4 kcal a gram, fibre at 2, fat at 9, alcohol
 * at 7.
 */
export function energyOfMacros(per100g: Per100g): number {
  const fiber = Math.min(per100g.fiber, per100g.carbs);
  return (
    4 * per100g.protein +
    4 * (per100g.carbs - fiber) +
    2 * fiber +
    9 * per100g.fat +
    7 * (per100g.alcohol ?? 0)
  );
}

/** How far the stated energy may sit from the macros' (D7). */
export const ENERGY_TOLERANCE = 0.2;
/** …or this many kcal, for foods with next to none (water, salt, coffee). */
const ENERGY_SLACK_KCAL = 10;

/**
 * Does the macros' energy sit within 20% of the energy stated (Da9)? Against
 * the stated kcal, not the larger of the two, so macros 25% over the
 * label don't pass.
 */
export function energyAgrees(per100g: Per100g): boolean {
  const macros = energyOfMacros(per100g);
  const diff = Math.abs(per100g.kcal - macros);
  return diff <= ENERGY_SLACK_KCAL || diff <= ENERGY_TOLERANCE * per100g.kcal;
}

/**
 * Are these the seed's own values for the key, from USDA? The seed's rows
 * for lime, lard, cocoa, vinegar, clove and baking powder fail the energy
 * check by nature (Da9's named exceptions), so a bank entry that only adds
 * a piece's weight to them is not re-checked on energy. Anything a person
 * or model supplies that differs is.
 */
export function isBuiltInPer100g(
  key: string,
  per100g: unknown,
  from?: string,
): boolean {
  if (from !== undefined && !from.startsWith("usda:")) return false;
  const seed = builtInNutritionOf(key);
  if (!seed || typeof per100g !== "object" || per100g === null) return false;
  const given = per100g as Record<string, unknown>;
  const own = seed.per100g as unknown as Record<string, unknown>;
  const names = new Set([...Object.keys(given), ...Object.keys(own)]);
  for (const name of names) {
    if ((given[name] ?? 0) !== (own[name] ?? 0)) return false;
  }
  return true;
}

export type NutrientsCheck =
  { ok: true; per100g: Per100g } | { ok: false; problems: string[] };

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/**
 * Nutrients per 100 g, checked (D7): each a finite number, none negative,
 * each within `NUTRIENT_MAX`, saturated fat within fat, sugars and fibre
 * within carbohydrate, fat + carbohydrate + protein (+ alcohol) within
 * 100 g, and the energy within 20% of the macros'. A missing nutrient is a
 * problem; extra fields are dropped. Values come back rounded: kcal and
 * mg whole (iron to 0.1), grams to 0.1.
 */
export function checkNutrients(
  raw: unknown,
  options: { skipEnergy?: boolean } = {},
): NutrientsCheck {
  const problems: string[] = [];
  const value = (raw ?? {}) as Record<string, unknown>;
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, problems: ["no nutrients given"] };
  }
  const out = {} as Per100g;
  for (const nutrient of NUTRIENTS) {
    const given = value[nutrient];
    if (typeof given !== "number" || !Number.isFinite(given)) {
      problems.push(`${NUTRIENT_LABELS[nutrient].toLowerCase()} is missing`);
      continue;
    }
    if (given < 0) {
      problems.push(`${NUTRIENT_LABELS[nutrient].toLowerCase()} is negative`);
      continue;
    }
    if (given > NUTRIENT_MAX[nutrient]) {
      problems.push(
        `${NUTRIENT_LABELS[nutrient].toLowerCase()} over ${NUTRIENT_MAX[nutrient]} ${NUTRIENT_UNITS[nutrient]} a 100 g`,
      );
      continue;
    }
    const unit = NUTRIENT_UNITS[nutrient];
    out[nutrient] =
      nutrient === "iron" || unit === "g" ? round(given, 1) : Math.round(given);
  }
  const alcohol = value.alcohol;
  if (alcohol !== undefined) {
    if (
      typeof alcohol !== "number" ||
      !Number.isFinite(alcohol) ||
      alcohol < 0 ||
      alcohol > 100
    ) {
      problems.push("alcohol is not 0–100 g");
    } else if (alcohol > 0) {
      out.alcohol = round(alcohol, 1);
    }
  }
  if (problems.length) return { ok: false, problems };
  if (out.satFat > out.fat + 0.05) {
    problems.push("saturated fat is more than the fat");
  }
  if (out.sugars > out.carbs + 0.5) {
    problems.push("sugars are more than the carbohydrate");
  }
  if (out.fiber > out.carbs + 0.5) {
    problems.push("fibre is more than the carbohydrate");
  }
  if (out.fat + out.carbs + out.protein + (out.alcohol ?? 0) > 101) {
    problems.push("fat, carbohydrate and protein come to more than 100 g");
  }
  if (!problems.length && !options.skipEnergy && !energyAgrees(out)) {
    problems.push(
      `${out.kcal} kcal is not within 20% of the ${Math.round(energyOfMacros(out))} kcal its fat, carbohydrate and protein give`,
    );
  }
  return problems.length ? { ok: false, problems } : { ok: true, per100g: out };
}

/** Per-piece weights, checked: each word a short lower-case name, each weight 0–10 kg. */
export function checkEach(raw: unknown): EachGrams | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("per-piece weights are not a list of sizes");
  }
  const out: Record<string, number> = {};
  for (const [word, grams] of Object.entries(raw)) {
    const size = fold(word).toLowerCase().trim();
    if (!/^[a-z][a-z ]{0,23}$/.test(size)) {
      throw new Error(`"${word}" is not a size word`);
    }
    if (
      typeof grams !== "number" ||
      !Number.isFinite(grams) ||
      grams <= 0 ||
      grams > EACH_MAX_GRAMS
    ) {
      throw new Error(`one ${size} must weigh between 0 and 10 kg`);
    }
    out[size] = round(grams, 1);
  }
  return Object.keys(out).length ? out : undefined;
}

const FROM_RE = /^(?:usda:[\w:+.-]{1,40}|you|model)$/;

function readEntry(value: unknown): NutritionBankEntry | undefined {
  const entry = value as NutritionBankEntry;
  if (
    !entry ||
    typeof entry.key !== "string" ||
    !entry.key ||
    typeof entry.name !== "string" ||
    typeof entry.from !== "string" ||
    !FROM_RE.test(entry.from)
  ) {
    return undefined;
  }
  const checked = checkNutrients(entry.per100g, {
    skipEnergy: isBuiltInPer100g(entry.key, entry.per100g, entry.from),
  });
  if (!checked.ok) return undefined;
  let each: EachGrams | undefined;
  try {
    each = checkEach(entry.each);
  } catch {
    return undefined;
  }
  return {
    key: entry.key,
    name: entry.name,
    per100g: checked.per100g,
    ...(each ? { each } : {}),
    from: entry.from,
    ...(typeof entry.updatedAt === "string"
      ? { updatedAt: entry.updatedAt }
      : {}),
  };
}

/** A bank file read: its good entries, plain-name choices and kinds' weights, and what was wrong with it, if anything. */
export interface NutritionBankRead {
  entries: NutritionBankEntry[];
  /** 59a: the plain-name choices that differ from the built-in. */
  defaults: Record<string, string>;
  /** 60c: the kinds' weights the person set; absent when none. */
  weights?: Record<string, KindWeights>;
  /** A hand edit gone wrong: not JSON, no `entries` list, or bad entries left out. */
  problem?: string;
}

/**
 * `conversions/nutrition.json`'s text, checked as the grams bank's is: the
 * good entries, and the problem when it isn't JSON, has no `entries`
 * list, or holds entries that fail the checks. A reader goes on with the
 * good entries (the seed under them); a write refuses the file, so a hand
 * edit is never overwritten.
 */
export function readNutritionBankText(text: string): NutritionBankRead {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      entries: [],
      defaults: {},
      problem: `${NUTRITION_BANK_FILE} isn't valid JSON`,
    };
  }
  const file = raw as Partial<NutritionBankFile> | null | undefined;
  const list = file?.entries;
  if (!Array.isArray(list)) {
    return {
      entries: [],
      defaults: {},
      problem: `${NUTRITION_BANK_FILE} has no "entries" list`,
    };
  }
  const entries = list.flatMap((value) => {
    const entry = readEntry(value);
    return entry ? [entry] : [];
  });
  const choices = readNutritionDefaults(file?.defaults);
  const kinds = readKindWeights(file?.weights);
  const weights = Object.keys(kinds.weights).length
    ? { weights: kinds.weights }
    : {};
  const bad = list.length - entries.length;
  const problems = [
    ...(bad
      ? [
          `${bad} entr${bad === 1 ? "y" : "ies"} in ${NUTRITION_BANK_FILE} ${bad === 1 ? "isn't" : "aren't"} a name with sane nutrients per 100 g, and ${bad === 1 ? "is" : "are"} left out`,
        ]
      : []),
    ...(choices.bad
      ? [
          `${choices.bad} of the plain-name choices in ${NUTRITION_BANK_FILE} ${choices.bad === 1 ? "isn't" : "aren't"} a known name and kind, and ${choices.bad === 1 ? "is" : "are"} left out`,
        ]
      : []),
    ...(kinds.bad
      ? [
          `${kinds.bad} of the kinds' weights in ${NUTRITION_BANK_FILE} ${kinds.bad === 1 ? "isn't" : "aren't"} a known name and kind with sane weights, and ${kinds.bad === 1 ? "is" : "are"} left out`,
        ]
      : []),
  ];
  return problems.length
    ? {
        entries,
        defaults: choices.defaults,
        ...weights,
        problem: problems.join("; "),
      }
    : { entries, defaults: choices.defaults, ...weights };
}
