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
import { gramsKeyOf } from "./gramsBank";
import { shoppingNameOf } from "./shoppingView";
import seedJson from "./nutritionSeed.json";
import {
  PLAIN_NAMES,
  chosenOption,
  namedOption,
  plainNameForWords,
  plainNameOfKey,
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

/** `conversions/nutrition.json`. */
export interface NutritionBankFile {
  entries: NutritionBankEntry[];
  /** 59a: what plain names mean, where it isn't the built-in (`nutritionPlainNames.ts`). */
  defaults?: Record<string, string>;
}

/** The bank as a reader lays it over the seed: a person's entries and their plain-name choices. */
export interface NutritionBank {
  entries: readonly NutritionBankEntry[];
  defaults?: NutritionDefaults;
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
 * none), or a size option's usual size — a white's or yolk's weight scaled
 * by the whole egg's when USDA gives it only one size.
 */
function optionFacts(
  base: NutritionFacts,
  name: PlainName,
  option: PlainNameOption,
  plain: NonNullable<NutritionFacts["plain"]>,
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
  return {
    ...facts,
    ...(base.each
      ? { each: base.each, ...(base.usual ? { usual: base.usual } : {}) }
      : {}),
    ...(base.cup ? { cup: base.cup } : {}),
    plain,
  };
}

/**
 * The seed, with a person's plain-name choices (59a) and then their
 * entries laid over it: an entry of theirs for a plain name's key wins
 * over the choice.
 */
export function nutritionTableOf(
  entries: readonly NutritionBankEntry[] = [],
  defaults: NutritionDefaults = {},
): NutritionTable {
  const table = new Map<string, NutritionFacts>();
  for (const [key, id] of Object.entries(NUTRITION_SEED.keys)) {
    const food = NUTRITION_SEED.foods[id];
    if (food) table.set(key, seedFacts(food));
  }
  for (const name of PLAIN_NAMES) {
    const { option, yours } = chosenOption(name, defaults);
    const plain = { name: name.id, option: option.label, yours };
    for (const key of name.keys) {
      const base = table.get(key);
      if (!base) continue;
      table.set(
        key,
        yours ? optionFacts(base, name, option, plain) : { ...base, plain },
      );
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

/** `nutritionTableOf` for a bank read whole (`readNutritionBankData`): its entries and choices. */
export function nutritionTableOfBank(bank: NutritionBank): NutritionTable {
  return nutritionTableOf(bank.entries, bank.defaults);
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
 * line's own size word (`lineGrams`).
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
    return plainNameOfKey(key) ? { ...facts, plain } : facts;
  }
  return optionFacts(facts, name, option, plain);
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

/** A bank file read: its good entries and plain-name choices, and what was wrong with it, if anything. */
export interface NutritionBankRead {
  entries: NutritionBankEntry[];
  /** 59a: the plain-name choices that differ from the built-in. */
  defaults: Record<string, string>;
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
  ];
  return problems.length
    ? { entries, defaults: choices.defaults, problem: problems.join("; ") }
    : { entries, defaults: choices.defaults };
}
