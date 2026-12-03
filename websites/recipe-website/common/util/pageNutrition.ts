/**
 * A source page's own nutrition label (58c): the JSON-LD
 * `Recipe.nutrition` a recipe page publishes (schema.org
 * `NutritionInformation`), kept on the recipe as `nutrition` when it is
 * imported and shown beside the worked-out label (58a's `recipeNutrition`)
 * as "From the source page".
 *
 * - **Only code writes it** (58c Dc1). The importer reads it off the page's
 *   JSON-LD; the local model's reading never makes one (36's extractor
 *   drops "nutrition facts" on purpose), and the recipe write schemas the
 *   MCP tools, the API and the curator advertise don't take it.
 * - **Per serving, in 58a's units** (kcal, g, mg) and 58a's nutrient ids,
 *   plus the two fats a page may state that the worked-out label doesn't
 *   count (`transFat`, `unsatFat`).
 * - **Bounded and checked**: a value that doesn't read ("<1 g", "a pinch",
 *   a unit that isn't the nutrient's), is negative, or passes the nutrient's
 *   cap is dropped, field by field; a part larger than its whole (saturated
 *   fat over fat, sugars over carbohydrate) is dropped too. A block with no
 *   value left is no block.
 * - **Never preferred silently** (D3's honesty): the panel shows both, and
 *   calories more than `LABELS_DIFFER` apart are said to differ.
 *
 * Pure, and safe in the browser.
 */
import { decodeHTML } from "entities";

/** The page label's nutrients: 58a's ids, plus the fats a page may add. */
export const PAGE_NUTRIENTS = [
  "kcal",
  "fat",
  "satFat",
  "transFat",
  "unsatFat",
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

export type PageNutrient = (typeof PAGE_NUTRIENTS)[number];

export const PAGE_NUTRIENT_UNITS: Readonly<
  Record<PageNutrient, "kcal" | "g" | "mg">
> = {
  kcal: "kcal",
  fat: "g",
  satFat: "g",
  transFat: "g",
  unsatFat: "g",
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

/**
 * The schema.org property each is read from. Potassium, calcium and iron
 * aren't schema.org's, but a few recipe plugins publish them by these names.
 */
export const PAGE_NUTRIENT_PROPERTIES: Readonly<Record<PageNutrient, string>> =
  {
    kcal: "calories",
    fat: "fatContent",
    satFat: "saturatedFatContent",
    transFat: "transFatContent",
    unsatFat: "unsaturatedFatContent",
    cholesterol: "cholesterolContent",
    sodium: "sodiumContent",
    carbs: "carbohydrateContent",
    fiber: "fiberContent",
    sugars: "sugarContent",
    protein: "proteinContent",
    potassium: "potassiumContent",
    calcium: "calciumContent",
    iron: "ironContent",
  };

/**
 * The most one serving is taken to hold of each: past it, the value is a
 * page's typo or a whole recipe's, and it is dropped. Generous — a serving
 * of a rich main can pass 1,500 kcal and 3,000 mg of sodium.
 */
export const PAGE_NUTRIENT_MAX: Readonly<Record<PageNutrient, number>> = {
  kcal: 5000,
  fat: 500,
  satFat: 300,
  transFat: 100,
  unsatFat: 400,
  cholesterol: 5000,
  sodium: 20000,
  carbs: 1000,
  fiber: 200,
  sugars: 1000,
  protein: 500,
  potassium: 20000,
  calcium: 10000,
  iron: 200,
};

/** The longest serving size kept ("1 slice (1/12 of the cake)"). */
export const SERVING_SIZE_MAX = 80;

/** The page's label as the recipe stores it (`Recipe.nutrition`). */
export interface PageNutrition {
  /** Where the label came from: the source page's own JSON-LD. */
  source: "page";
  /** One serving, in kcal, g and mg. Only what the page stated and read. */
  perServing: Partial<Record<PageNutrient, number>>;
  /** The page's own words for a serving ("1 slice"), when it gave them. */
  servingSize?: string;
  /** When it was read off the page (ms since the epoch). */
  readAt: number;
}

/** A label may be read at most this far ahead of now (a clock's drift). */
const READ_AT_SLACK = 24 * 60 * 60 * 1000;

/** Calories this far apart (a share of the page's) are said to differ. */
export const LABELS_DIFFER = 0.25;

/* ------------------------------------------------------------------ */
/* Reading a value                                                     */
/* ------------------------------------------------------------------ */

/**
 * A number as pages write it: "1,200" (a thousands comma: exactly three
 * digits after it), "2,5" (a decimal comma), "0.5", ".5".
 */
function readNumber(
  text: string,
  unit: "kcal" | "g" | "mg",
): number | undefined {
  /* "1.200" is 1,200 in much of Europe and 1.2 here: for kcal and mg, a
     dot and exactly three digits after a non-zero lead is ambiguous, and
     the value is dropped rather than guessed (Dc5). */
  if (unit !== "g" && /^[1-9]\d{0,2}\.\d{3}$/.test(text)) {
    return undefined;
  }
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)) {
    return Number(text.replaceAll(",", ""));
  }
  if (/^\d+,\d+$/.test(text)) return Number(text.replace(",", "."));
  if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return Number(text);
  return undefined;
}

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?|\.\d+`;
/* A number, then a unit word, then the end or a break — never "1/2 g". */
const VALUE = new RegExp(
  String.raw`^(${NUMBER})\s*([a-zµμ]+)?\.?(?=$|[\s,;:(])`,
  "u",
);

/** How many of `unit` one of the unit written is. */
function unitFactor(
  written: string | undefined,
  unit: "kcal" | "g" | "mg",
): number | undefined {
  if (!written) return 1;
  if (unit === "kcal") {
    if (/^(?:k?cals?|kilocalories?|calories?|calorie)$/.test(written)) return 1;
    if (/^(?:kj|kilojoules?)$/.test(written)) return 1 / 4.184;
    return undefined;
  }
  const grams = /^(?:g|gr|grams?|gm)$/.test(written)
    ? 1
    : /^(?:mg|milligrams?)$/.test(written)
      ? 1 / 1000
      : /^(?:mcg|µg|μg|ug|micrograms?)$/.test(written)
        ? 1 / 1_000_000
        : undefined;
  if (grams === undefined) return undefined;
  return unit === "g" ? grams : grams * 1000;
}

/**
 * A stored value's precision, so a unit's conversion leaves no float noise
 * (0.45, not 0.45000000000000007): kcal to 0.1, grams and milligrams to
 * 0.01 (iron is a few milligrams).
 */
function tidy(value: number, unit: "kcal" | "g" | "mg"): number {
  const step = unit === "kcal" ? 10 : 100;
  return Math.round(value * step) / step;
}

/**
 * One schema.org value in `unit`: "250 kcal", "250 calories", "9 g",
 * "320mg", "1,200 mg", "0.4 g" of sodium (400 mg), "1046 kJ", a bare number
 * (the nutrient's own unit). `undefined` for what doesn't read: "<1 g", "a
 * pinch", "1/2 g", a unit of another kind ("9 g" of calories).
 */
export function readNutrientValue(
  raw: unknown,
  unit: "kcal" | "g" | "mg",
): number | undefined {
  let value: number | undefined;
  if (typeof raw === "number") {
    value = raw;
  } else if (typeof raw === "string") {
    const text = decodeHTML(raw).trim().toLowerCase().replace(/\s+/g, " ");
    const match = VALUE.exec(text);
    if (!match) return undefined;
    /* "13 %DV", "100 %": a share, not an amount. */
    if (/^\s*%/.test(text.slice(match[0].length))) return undefined;
    const number = readNumber(match[1], unit);
    const factor = unitFactor(match[2], unit);
    if (number === undefined || factor === undefined) return undefined;
    value = number * factor;
  } else {
    return undefined;
  }
  if (!Number.isFinite(value) || value < 0) return undefined;
  return tidy(value, unit);
}

/* ------------------------------------------------------------------ */
/* Reading a block                                                     */
/* ------------------------------------------------------------------ */

/** Parts that can't be more than their whole (half a gram of slack). */
const PARTS: readonly [PageNutrient, PageNutrient][] = [
  ["satFat", "fat"],
  ["transFat", "fat"],
  ["unsatFat", "fat"],
  ["sugars", "carbs"],
  ["fiber", "carbs"],
];

/** Values in range, and no part larger than its whole. */
function bounded(
  values: Partial<Record<PageNutrient, number>>,
): Partial<Record<PageNutrient, number>> {
  const kept: Partial<Record<PageNutrient, number>> = {};
  for (const nutrient of PAGE_NUTRIENTS) {
    const value = values[nutrient];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    if (value < 0 || value > PAGE_NUTRIENT_MAX[nutrient]) continue;
    kept[nutrient] = value;
  }
  /* Saturated, trans and unsaturated fat together can't pass the fat
     (a gram of slack): when they do, the parts go and the fat stays. */
  const fat = kept.fat;
  if (fat !== undefined) {
    const parts =
      (kept.satFat ?? 0) + (kept.transFat ?? 0) + (kept.unsatFat ?? 0);
    if (parts > fat + 1) {
      delete kept.satFat;
      delete kept.transFat;
      delete kept.unsatFat;
    }
  }
  for (const [part, whole] of PARTS) {
    const value = kept[part];
    const of = kept[whole];
    if (value !== undefined && of !== undefined && value > of + 0.5) {
      delete kept[part];
    }
  }
  return kept;
}

function servingSizeOf(raw: unknown): string | undefined {
  const text =
    typeof raw === "number" && Number.isFinite(raw)
      ? String(raw)
      : typeof raw === "string"
        ? decodeHTML(raw).replace(/\s+/g, " ").trim()
        : "";
  if (!text || text.length > SERVING_SIZE_MAX) return undefined;
  return text;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * The page label a JSON-LD `Recipe.nutrition` holds, read at `readAt`:
 * each nutrient read and checked (`readNutrientValue`, the caps, parts
 * within wholes), the serving size kept as the page wrote it. An array is
 * read for its first block with a value. `undefined` when nothing reads.
 */
export function pageNutritionOf(
  raw: unknown,
  readAt: number,
): PageNutrition | undefined {
  if (Array.isArray(raw)) {
    /* One level only: a nested array is not a block (and a deep one must
       not overflow the stack). */
    for (const entry of raw) {
      if (!isRecord(entry)) continue;
      const read = pageNutritionOf(entry, readAt);
      if (read) return read;
    }
    return undefined;
  }
  if (!isRecord(raw)) return undefined;
  const values: Partial<Record<PageNutrient, number>> = {};
  for (const nutrient of PAGE_NUTRIENTS) {
    const value = readNutrientValue(
      raw[PAGE_NUTRIENT_PROPERTIES[nutrient]],
      PAGE_NUTRIENT_UNITS[nutrient],
    );
    if (value !== undefined) values[nutrient] = value;
  }
  const perServing = bounded(values);
  if (Object.keys(perServing).length === 0) return undefined;
  const servingSize = servingSizeOf(raw.servingSize);
  return {
    source: "page",
    perServing,
    ...(servingSize ? { servingSize } : {}),
    readAt,
  };
}

/**
 * A stored or posted label checked again (a recipe file, the form's hidden
 * field): the same bounds as a read, unknown keys and bad values dropped.
 * `undefined` when it isn't a page label or nothing is left.
 */
export function checkPageNutrition(raw: unknown): PageNutrition | undefined {
  if (!isRecord(raw) || raw.source !== "page" || !isRecord(raw.perServing)) {
    return undefined;
  }
  const readAt = raw.readAt;
  if (
    typeof readAt !== "number" ||
    !Number.isFinite(readAt) ||
    readAt <= 0 ||
    readAt > Date.now() + READ_AT_SLACK
  ) {
    return undefined;
  }
  const given = raw.perServing;
  const values: Partial<Record<PageNutrient, number>> = {};
  for (const nutrient of PAGE_NUTRIENTS) {
    const value = given[nutrient];
    if (typeof value === "number") values[nutrient] = value;
  }
  const perServing = bounded(values);
  if (Object.keys(perServing).length === 0) return undefined;
  const servingSize =
    typeof raw.servingSize === "string"
      ? servingSizeOf(raw.servingSize)
      : undefined;
  return {
    source: "page",
    perServing,
    ...(servingSize ? { servingSize } : {}),
    readAt,
  };
}

/** The form's hidden field: the label as JSON text, `""` for none. */
export function pageNutritionFromText(
  text: string | undefined,
): PageNutrition | undefined {
  if (!text?.trim()) return undefined;
  try {
    return checkPageNutrition(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/**
 * What a form save stores (58c): a create takes the posted label (the
 * import's, from the hidden field); an update keeps the stored one, so the
 * form never changes it and a tab opened before it was stored can't drop
 * it.
 */
export function savedPageNutrition(
  save:
    | { kind: "create"; posted: PageNutrition | undefined }
    | { kind: "update"; stored: unknown },
): PageNutrition | undefined {
  return save.kind === "create"
    ? checkPageNutrition(save.posted)
    : checkPageNutrition(save.stored);
}

/* ------------------------------------------------------------------ */
/* Comparing                                                           */
/* ------------------------------------------------------------------ */

export interface LabelDifference {
  /** The page's calories a serving. */
  page: number;
  /** The worked-out label's. */
  worked: number;
  /** `(worked − page) / page`: +0.3 is the worked-out label 30% higher. */
  ratio: number;
  /** More than `LABELS_DIFFER` apart: said, never settled for one. */
  differs: boolean;
}

/**
 * How far the worked-out calories a serving are from the page's, as a share
 * of the page's. `undefined` when either is missing or the page's is 0 (a
 * share of nothing).
 */
export function labelDifference(
  page: number | undefined,
  worked: number | undefined,
): LabelDifference | undefined {
  if (page === undefined || worked === undefined) return undefined;
  if (!(page > 0) || !Number.isFinite(worked) || worked < 0) return undefined;
  const ratio = (worked - page) / page;
  return { page, worked, ratio, differs: Math.abs(ratio) > LABELS_DIFFER };
}
