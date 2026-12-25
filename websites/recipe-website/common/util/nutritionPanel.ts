/**
 * The Nutrition panel's data (58b), worked out **on the server** from
 * 58a's `recipeNutrition`: the label in label order, the coverage line
 * (D3), the servings and their ≈ (D4), and each line's story for "How
 * this was worked out". The client components get `NutritionPanelData`
 * (`nutritionLabel.ts`), plain numbers and words, so neither the USDA
 * seed nor the grams bank ships to the browser.
 *
 * `missingNutritionOf` is the edit page's step 1 and the CLI's list: the
 * lines the bank can't count and what the model could be asked for each
 * — nutrients per 100 g for a key the bank lacks, a piece's weight for a
 * counted line with none (D7).
 *
 * Server only: it imports the bank and the seed's map.
 */
import type { Recipe } from "../controller/types";
import { readChoices } from "./readChoices";
import type { Choices, Picks } from "./alternatives";
import { isDrinkRecipe } from "./drinkCount";
import { gramsKeyOf } from "./gramsBank";
import { parseAmount } from "./ingredientAmount";
import { readLine } from "./suggestGrams";
import { stripMarkup } from "./ingredientNames";
import {
  NUTRIENT_LABELS,
  NUTRIENT_UNITS,
  nutritionTableOf,
  type EachGrams,
  type Nutrient,
  type NutritionBank,
  type NutritionBankEntry,
  type NutritionFrom,
  type NutritionTable,
  type Per100g,
} from "./nutritionBank";
import { NUTRITION_SEED_ROWS } from "./nutritionSeedMap";
import {
  recipeNutrition,
  type NutritionLine,
  type NutritionTables,
  type RecipeNutrition,
} from "./nutrition";
import { labelDifference, PAGE_NUTRIENTS } from "./pageNutrition";
import {
  COMPARE_NUTRIENTS,
  NUTRITION_PATHS_MAX,
  nutritionPathKey,
  roundByUnit,
  type CompareNutrient,
  type NotCounted,
  type NutritionChoicesData,
  type NutritionOptionShare,
  type NutritionPagePanel,
  type NutritionPanelData,
  type NutritionPanelLine,
  type NutritionPanelRow,
  type NutritionPathLabel,
} from "./nutritionLabel";

type PanelRecipe = Pick<
  Recipe,
  "ingredients" | "instructions" | "recipeYield" | "tags" | "drink"
> &
  Partial<Pick<Recipe, "nutrition">>;

/** The label's rows, in label order (D2): what sits under what. */
const LABEL_ORDER: readonly {
  key: Nutrient | "addedSugars";
  indent?: 1 | 2;
}[] = [
  { key: "kcal" },
  { key: "fat" },
  { key: "satFat", indent: 1 },
  { key: "cholesterol" },
  { key: "sodium" },
  { key: "carbs" },
  { key: "fiber", indent: 1 },
  { key: "sugars", indent: 1 },
  { key: "addedSugars", indent: 2 },
  { key: "protein" },
  { key: "potassium" },
  { key: "calcium" },
  { key: "iron" },
];

let houseWords: Map<string, ReadonlySet<string>> | undefined;

/** `usda:<fdcId>` → the piece words the house estimated (58a Da7), not USDA. */
function houseEachWords(): Map<string, ReadonlySet<string>> {
  if (houseWords) return houseWords;
  houseWords = new Map();
  for (const row of NUTRITION_SEED_ROWS) {
    if ("fdcId" in row && row.each) {
      houseWords.set(`usda:${row.fdcId}`, new Set(Object.keys(row.each)));
    }
  }
  return houseWords;
}

/** Whether a line's piece weight is one of the house's estimates (not when it is the person's, 60c). */
function isHouseWeight(line: NutritionLine): boolean {
  if (line.how !== "each" || !line.from || !line.why) return false;
  if (line.yourWeight) return false;
  const words = houseEachWords().get(line.from);
  if (!words) return false;
  return [...words].some((word) =>
    new RegExp(`\\b${word}(?:e?s)?, [\\d.]+ ?k?g each`).test(line.why!),
  );
}

function sourceText(line: NutritionLine): string | undefined {
  const from = line.from;
  if (!from) return undefined;
  if (line.estimate) return "the model's, not in the bank yet";
  if (from === "usda:mix") return "USDA rows, mixed (built in)";
  if (from.startsWith("usda:")) return "USDA (built in)";
  if (from === "model") return "the model's, kept";
  return "yours";
}

/** "plain “butter” is unsalted (your choice)", "“2% milk”: the line says so" (59a). */
function plainText(line: NutritionLine): string | undefined {
  const plain = line.plain;
  if (!plain) return undefined;
  const kind = plain.option.toLowerCase();
  if (plain.named) return `${kind} ${plain.name}, as the line says`;
  return `plain “${plain.name}” is ${kind} (${plain.yours ? "your choice" : "built in"})`;
}

function statusText(line: NutritionLine): string {
  switch (line.status) {
    case "counted":
      return "counted";
    case "as-needed":
      return "as needed: not counted";
    case "not-in-bank":
      return "not in the bank: not counted";
    case "linked":
      return "a linked recipe: not counted";
    default:
      return line.reason === "no-amount"
        ? "no amount it can read: not counted"
        : "no way to weigh it: not counted";
  }
}

function notCounted(line: NutritionLine): NotCounted | undefined {
  switch (line.status) {
    case "as-needed":
      return { text: line.text };
    case "no-grams":
      return {
        text: line.text,
        why: line.key ? "no grams" : "not in the bank",
      };
    case "not-in-bank":
      return { text: line.text, why: "not in the bank" };
    case "linked":
      return { text: line.text, why: "a linked recipe" };
    default:
      return undefined;
  }
}

/** "From 14 of 16 lines (97% by weight)." */
export function coverageText(
  counted: number,
  of: number,
  percent: number,
): string {
  if (of === 0) return "No ingredient lines to count.";
  if (counted === of) {
    return of === 1 ? "From its one line." : `From all ${of} lines.`;
  }
  /* Every gram it could find counted: the rest have no weight to share. */
  if (percent >= 100) return `From ${counted} of ${of} lines.`;
  return `From ${counted} of ${of} lines (${percent}% by weight).`;
}

/**
 * The source page's label as the panel shows it (58c), with the calorie
 * comparison (Dc6) against the worked-out row. None without a label.
 */
export function pagePanelOf(
  page: PanelRecipe["nutrition"],
  rows: readonly NutritionPanelRow[],
): NutritionPagePanel | undefined {
  /* Recipes from before 58c can hold a scraped `{ calories }` instead. */
  if (!page?.perServing) return undefined;
  const values: Record<string, number> = {};
  for (const key of PAGE_NUTRIENTS) {
    const value = page.perServing[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      values[key] = value;
    }
  }
  if (Object.keys(values).length === 0) return undefined;
  const worked = rows.find((row) => row.key === "kcal")?.perServing;
  const diff = labelDifference(values.kcal, worked);
  /* 59b: "<1 g" — counted as 0.5, shown as the page wrote it. */
  const lessThan = PAGE_NUTRIENTS.filter(
    (key) => page.lessThan?.[key] === true && key in values,
  );
  return {
    ...(page.servingSize ? { servingSize: page.servingSize } : {}),
    values,
    ...(lessThan.length > 0 ? { lessThan } : {}),
    ...(diff
      ? {
          compare: {
            page: diff.page,
            worked: diff.worked,
            percent: Math.round(Math.abs(diff.ratio) * 100),
            higher: diff.ratio > 0,
            differs: diff.differs,
          },
        }
      : {}),
  };
}

/** The panel's data from a worked-out label. */
export function panelOf(
  recipe: PanelRecipe,
  result: RecipeNutrition,
): NutritionPanelData {
  const rows: NutritionPanelRow[] = LABEL_ORDER.map(({ key, indent }) => ({
    key,
    label: key === "addedSugars" ? "Added sugars" : NUTRIENT_LABELS[key],
    unit: key === "addedSugars" ? "g" : NUTRIENT_UNITS[key],
    ...(indent ? { indent: true } : {}),
    perServing: result.perServing[key],
    total: result.exact.total[key],
  }));
  const shown = result.lines.filter(
    (line) => line.status !== "heading" && line.status !== "choice-skipped",
  );
  const lines: NutritionPanelLine[] = shown.map((line) => ({
    line: line.index + 1,
    text: line.text,
    status: line.status as NutritionPanelLine["status"],
    statusText: statusText(line),
    ...(line.grams !== undefined ? { grams: line.grams } : {}),
    ...(line.how ? { how: line.how } : {}),
    ...(line.why ? { why: line.why } : {}),
    ...(line.key ? { key: line.key } : {}),
    ...(line.loose ? { loose: true } : {}),
    ...(isHouseWeight(line) ? { house: true } : {}),
    ...(line.estimate ? { estimate: true } : {}),
    ...(sourceText(line) ? { source: sourceText(line) } : {}),
    ...(line.added ? { added: true } : {}),
    ...(plainText(line) ? { plain: plainText(line) } : {}),
  }));
  const percent = Math.floor(result.coverage.byWeight * 100 + 1e-9);
  const page = pagePanelOf(recipe.nutrition, rows);
  return {
    noun: isDrinkRecipe(recipe) ? "drink" : "serving",
    servings: { ...result.servings },
    rows,
    coverage: {
      counted: result.coverage.counted,
      of: result.coverage.of,
      percent,
      text: coverageText(result.coverage.counted, result.coverage.of, percent),
      notCounted: shown.flatMap((line) => {
        const each = notCounted(line);
        return each ? [each] : [];
      }),
    },
    addedFrom: result.addedSugars.keys,
    modelEstimate: shown.some((line) => line.estimate),
    firstOptions: readChoices(recipe).sets.length > 0,
    lines,
    ...(page ? { page } : {}),
  };
}

/**
 * The recipe page's Nutrition panel, or none when no line counts (a label
 * of zeros would say something false). A recipe with alternatives carries
 * the label on each path of picks (59a, `choices`): the default path's is
 * the panel itself.
 */
export function nutritionPanelOf(
  recipe: PanelRecipe,
  tables: NutritionTables,
): NutritionPanelData | undefined {
  if (!recipe.ingredients?.length) return undefined;
  const result = recipeNutrition(recipe, tables);
  if (result.coverage.counted === 0) return undefined;
  return withChoices(panelOf(recipe, result), recipe, tables, result);
}

// --- the label on each path of picks (59a, Roger's b02) --------------------

/**
 * Every combination of picks, when there are at most `NUTRITION_PATHS_MAX`;
 * else the default and each set's other options with the rest on their
 * first. The default path first.
 */
function pathPicks(choices: Choices): { picks: Picks[]; every: boolean } {
  const count = choices.sets.reduce(
    (product, set) => product * set.options.length,
    1,
  );
  const first: Picks = Object.fromEntries(
    choices.sets.map((set) => [set.key, set.options[0].slug]),
  );
  if (count <= NUTRITION_PATHS_MAX) {
    let all: Picks[] = [{}];
    for (const set of choices.sets) {
      all = all.flatMap((picks) =>
        set.options.map((option) => ({ ...picks, [set.key]: option.slug })),
      );
    }
    return { picks: all, every: true };
  }
  const picks: Picks[] = [first];
  for (const set of choices.sets) {
    for (const option of set.options.slice(1)) {
      picks.push({ ...first, [set.key]: option.slug });
    }
  }
  return { picks, every: false };
}

/** What one option's own lines add to a serving on a path. */
function optionShare(
  result: RecipeNutrition,
  lines: readonly number[],
): NutritionOptionShare {
  const own = new Set(lines);
  const sum = Object.fromEntries(
    COMPARE_NUTRIENTS.map((nutrient) => [nutrient, 0]),
  ) as Record<CompareNutrient, number>;
  let counted = 0;
  let of = 0;
  for (const line of result.lines) {
    if (!own.has(line.index) || line.status === "heading") continue;
    if (line.status === "choice-skipped") continue;
    of++;
    if (line.status !== "counted" || !line.amounts) continue;
    counted++;
    for (const nutrient of COMPARE_NUTRIENTS) {
      sum[nutrient] += line.amounts[nutrient];
    }
  }
  const perServing = Object.fromEntries(
    COMPARE_NUTRIENTS.map((nutrient) => [
      nutrient,
      roundByUnit(
        NUTRIENT_UNITS[nutrient],
        sum[nutrient] / result.servings.count,
      ),
    ]),
  ) as Record<CompareNutrient, number>;
  return { perServing, counted, of };
}

/**
 * `data` with the label on each path of `recipe`'s picks (59a): worked out
 * here, on the server, so the client swaps numbers when the reader picks,
 * and "Compare options" reads each option's share, without the seed.
 * `result` is the default path's, already worked out.
 */
export function withChoices(
  data: NutritionPanelData,
  recipe: PanelRecipe,
  tables: NutritionTables,
  result: RecipeNutrition,
): NutritionPanelData {
  const choices = readChoices(recipe);
  if (choices.sets.length === 0) return data;
  const sets: NutritionChoicesData["sets"] = choices.sets.map((set) => ({
    key: set.key,
    label: set.label,
    options: set.options.map((option) => ({
      slug: option.slug,
      label: option.label,
    })),
  }));
  const { picks, every } = pathPicks(choices);
  const defaultKey = nutritionPathKey(sets);
  const shownLines = new Set(data.lines.map((line) => line.line));
  const extra = new Map<number, NutritionPanelLine>();
  const paths: Record<string, NutritionPathLabel> = {};
  for (const pick of picks) {
    const key = nutritionPathKey(sets, pick);
    const onPath =
      key === defaultKey ? result : recipeNutrition(recipe, tables, pick);
    const panel = key === defaultKey ? data : panelOf(recipe, onPath);
    for (const line of panel.lines) {
      if (!shownLines.has(line.line)) extra.set(line.line, line);
    }
    const options: Record<string, NutritionOptionShare> = {};
    for (const set of choices.sets) {
      const option =
        set.options.find((each) => each.slug === pick[set.key]) ??
        set.options[0];
      options[set.key] = optionShare(onPath, option.ingredientLines);
    }
    paths[key] = {
      servings: panel.servings,
      perServing: Object.fromEntries(
        panel.rows.map((row) => [row.key, row.perServing]),
      ),
      /* To a hundredth: the scaler rounds again, and the page stays small. */
      total: Object.fromEntries(
        panel.rows.map((row) => [row.key, Math.round(row.total * 100) / 100]),
      ),
      coverage: panel.coverage,
      addedFrom: panel.addedFrom,
      modelEstimate: panel.modelEstimate,
      lines: panel.lines.map((line) => line.line),
      ...(panel.page?.compare ? { pageCompare: panel.page.compare } : {}),
      options,
    };
  }
  return {
    ...data,
    choices: {
      sets,
      paths,
      every,
      lines: [...extra.values()].sort((a, b) => a.line - b.line),
    },
  };
}

// --- the model's values, laid over the bank (the edit page, the CLI) ------

/** One ingredient's values from the model: nutrients, a piece's weight, or both. */
export interface ModelValues {
  key: string;
  per100g?: Per100g;
  each?: EachGrams;
}

/**
 * The entry a model's values make with the bank under them: its nutrients
 * (or the bank's, for a piece weight alone) and its piece weights merged
 * over the bank's. `from` is "model" when the nutrients are the model's,
 * else the bank entry's own. None when there are no nutrients to go by.
 */
export function modelEntryOf(
  table: NutritionTable,
  values: ModelValues,
): Omit<NutritionBankEntry, "updatedAt"> | undefined {
  const base = table.get(values.key);
  const per100g = values.per100g ?? base?.per100g;
  if (!per100g) return undefined;
  const each =
    values.each || base?.each ? { ...base?.each, ...values.each } : undefined;
  const from: NutritionFrom =
    !values.per100g && base && /^(?:usda:|you$|model$)/.test(base.from)
      ? (base.from as NutritionFrom)
      : "model";
  return {
    key: values.key,
    name: base?.name && base.origin !== "built-in" ? base.name : values.key,
    per100g,
    ...(each && Object.keys(each).length ? { each } : {}),
    from,
  };
}

/**
 * The bank with a model's values laid over it, not saved (the edit page's
 * marks, the CLI's `--model`), and their keys: the label marks those lines
 * ≈ Model (`NutritionTables.pending`).
 */
export function withModelValues(
  stored: NutritionBank | readonly NutritionBankEntry[],
  values: readonly ModelValues[],
): { nutrition: NutritionTable; pending: Set<string> } {
  const read: NutritionBank = Array.isArray(stored)
    ? { entries: stored as readonly NutritionBankEntry[] }
    : (stored as NutritionBank);
  const entries = read.entries;
  const defaults = read.defaults ?? {};
  const weights = read.weights ?? {};
  const bank = nutritionTableOf(entries, defaults, weights);
  const laid = values.flatMap((each) => {
    const entry = modelEntryOf(bank, each);
    return entry ? [entry] : [];
  });
  const pending = new Set(laid.map((entry) => entry.key));
  return {
    nutrition: nutritionTableOf(
      [...entries.filter((entry) => !pending.has(entry.key)), ...laid],
      defaults,
      weights,
    ),
    pending,
  };
}

// --- what the model could be asked (the edit page's step 1, the CLI) -----

/** What a key needs from the model (D7). */
export type NutritionNeed = "nutrients" | "each" | "both";

/** One key to ask about: the lines that name it, and what it lacks. */
export interface NutritionAsk {
  /** `gramsKeyOf` the line: the bank entry's name. */
  key: string;
  /** A line naming it, markup off, for the model to read. */
  text: string;
  /** 1-based. */
  lines: number[];
  need: NutritionNeed;
  /** The word one piece is weighed by ("medium", "bunch"), when `each` is asked. */
  word?: string;
  /** "not in the bank", "no weight for one medium". */
  why: string;
}

/** A line nobody here can count, and why. */
export interface NutritionLeft {
  line: number;
  text: string;
  why: string;
}

export interface NutritionMissing {
  asks: NutritionAsk[];
  left: NutritionLeft[];
}

const SIZE_WORDS = ["extra large", "jumbo", "large", "medium", "small"];

/**
 * The word one piece of a counted line is weighed by, as `lineGrams`
 * looks it up: a container's unit ("1 bunch kale" is `bunch`), else the
 * size the line names, else `medium`.
 */
export function eachWordOf(stored: string): string {
  const container = parseAmount(stored)?.parts.find(
    (part) => part.family === "container" && part.qty > 0,
  );
  if (container?.unit) return container.unit;
  const plain = ` ${stripMarkup(stored).toLowerCase()} `;
  return SIZE_WORDS.find((size) => plain.includes(` ${size} `)) ?? "medium";
}

const mergeNeed = (a: NutritionNeed, b: NutritionNeed): NutritionNeed =>
  a === b ? a : "both";

/**
 * The lines the bank can't count, as asks for the model — a key's
 * nutrients, a piece's weight, or both — one a key; and the lines no ask
 * helps (no amount, a volume with no density: Add grams weighs those).
 */
export function missingNutritionOf(
  recipe: Pick<Recipe, "ingredients">,
  result: RecipeNutrition,
): NutritionMissing {
  const ingredients = recipe.ingredients ?? [];
  const asks = new Map<string, NutritionAsk>();
  const left: NutritionLeft[] = [];
  const add = (
    key: string,
    line: NutritionLine,
    need: NutritionNeed,
    why: string,
    word?: string,
  ) => {
    const had = asks.get(key);
    if (had) {
      had.lines.push(line.index + 1);
      const merged = mergeNeed(had.need, need);
      if (merged !== had.need) {
        had.need = merged;
        had.why = "not in the bank, and no weight for one";
      }
      had.word ??= word;
      return;
    }
    asks.set(key, {
      key,
      text: line.text,
      lines: [line.index + 1],
      need,
      ...(word ? { word } : {}),
      why,
    });
  };
  for (const line of result.lines) {
    const stored = ingredients[line.index]?.ingredient ?? "";
    if (line.status === "not-in-bank") {
      const key = gramsKeyOf(stored);
      if (key) add(key, line, "nutrients", "not in the bank");
      else {
        left.push({
          line: line.index + 1,
          text: line.text,
          why: "no ingredient name it can read",
        });
      }
      continue;
    }
    if (line.status !== "no-grams") continue;
    const read = readLine(stored);
    if (line.reason === "no-amount" || read.kind === "other") {
      left.push({
        line: line.index + 1,
        text: line.text,
        why:
          line.reason === "no-amount"
            ? "no amount it can read"
            : "its amount mixes units it can't weigh",
      });
      continue;
    }
    if (read.kind === "counted") {
      const key = line.key ?? gramsKeyOf(stored);
      if (!key) continue;
      const word = eachWordOf(stored);
      if (line.key) add(key, line, "each", `no weight for one ${word}`, word);
      else {
        add(key, line, "both", "not in the bank, and no weight for one", word);
      }
      continue;
    }
    if (read.kind === "volume") {
      if (!line.key) {
        const key = gramsKeyOf(stored);
        if (key) add(key, line, "nutrients", "not in the bank");
      }
      left.push({
        line: line.index + 1,
        text: line.text,
        why: "no grams a cup for it: Add grams can weigh it",
      });
    }
  }
  return { asks: [...asks.values()], left };
}
