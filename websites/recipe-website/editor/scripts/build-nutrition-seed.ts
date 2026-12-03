/*
 * Writes the nutrition bank's built-in seed (58a, D5),
 * `common/util/nutritionSeed.json`, from USDA FoodData Central's SR Legacy
 * CSV (public domain):
 *
 *   curl -sSLo sr.zip https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip
 *   unzip sr.zip -d <dir>
 *   pnpm exec tsx ./scripts/build-nutrition-seed.ts <dir>/FoodData_Central_sr_legacy_food_csv_2018-04 [--out <file>]
 *
 * The CSV is never committed; the JSON is. Which food each key is comes
 * from `common/util/nutritionSeedMap.ts` (curated by hand); this script
 * only reads the rows it names:
 *
 * - **per100g**: kcal, fat, satFat, cholesterol, sodium, carbs, fiber,
 *   sugars, protein, potassium, calcium, iron (kcal, g, mg), and alcohol
 *   where there is some (it carries energy). A nutrient SR Legacy leaves
 *   blank counts as 0 and is listed in `none`. Sugars and fibre are
 *   capped at the carbohydrate, which USDA gives "by difference".
 * - **each**: what one piece weighs, from `food_portion` — "1 large" is
 *   `large`, "1 clove" `clove`, "3 cloves = 9 g" `clove: 3`, "stalk,
 *   medium" `stalk` (a medium one first, as a line without a size means
 *   medium). Volume and weight measures and "NLEA serving" are not pieces.
 * - **cup**: USDA's grams in a US cup ("cup", else the first "cup, …"
 *   row; else a tablespoon × 16, a fluid ounce × 8 or a teaspoon × 48;
 *   a mix's is its first row's), for a volume line
 *   whose key the grams bank lacks.
 * - **mixes** (simple syrup, a starter…) are their rows' values by share.
 *
 * Foods are written once, one line each, and keys point at them, so the
 * file stays small. Reads only the directory it is given; writes only the
 * JSON.
 */
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import {
  NUTRITION_SEED_ROWS,
  seedKeyMap,
  type SeedRow,
} from "recipe-website-common/util/nutritionSeedMap";
import {
  NUTRIENTS,
  energyAgrees,
  energyOfMacros,
  type Nutrient,
  type NutritionSeedFile,
  type Per100g,
  type SeedFoodFacts,
} from "recipe-website-common/util/nutritionBank";

/** SR Legacy's nutrient ids. */
const NUTRIENT_IDS: Readonly<Record<Nutrient, readonly string[]>> = {
  kcal: ["1008"],
  fat: ["1004"],
  satFat: ["1258"],
  cholesterol: ["1253"],
  sodium: ["1093"],
  carbs: ["1005"],
  fiber: ["1079"],
  /* "Sugars, Total", then the NLEA total. */
  sugars: ["2000", "1063"],
  protein: ["1003"],
  potassium: ["1092"],
  calcium: ["1087"],
  iron: ["1089"],
};
const ALCOHOL_ID = "1018";

/** One CSV line's fields (quoted, `""` for a quote). */
function csvFields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(field);
      field = "";
    } else field += c;
  }
  out.push(field);
  return out;
}

async function eachRow(
  file: string,
  visit: (row: Record<string, string>) => void,
): Promise<void> {
  const lines = createInterface({ input: createReadStream(file) });
  let header: string[] | undefined;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const fields = csvFields(line);
    if (!header) {
      header = fields;
      continue;
    }
    const row: Record<string, string> = {};
    header.forEach((name, index) => (row[name] = fields[index] ?? ""));
    visit(row);
  }
}

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

function rounded(per100g: Per100g): Per100g {
  const out = {} as Per100g;
  for (const nutrient of NUTRIENTS) {
    const value = per100g[nutrient];
    out[nutrient] =
      nutrient === "kcal"
        ? Math.round(value)
        : nutrient === "iron" ||
            ["fat", "satFat", "carbs", "fiber", "sugars", "protein"].includes(
              nutrient,
            )
          ? round(value, 1)
          : Math.round(value);
  }
  if (per100g.alcohol) out.alcohol = round(per100g.alcohol, 1);
  return out;
}

/** Measures that are volumes, weights or servings, never one piece. */
const NOT_PIECES =
  /^(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|fl|fluid|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|liters?|quarts?|pints?|gallons?|nlea|serving|servings|dash|pinch|cubic)$/;

const SIZE_PREFERENCE = ["medium", "", "large", "small"];

function singular(word: string): string {
  if (/(?:lea|loa|hal)ves$/.test(word)) return word.replace(/ves$/, "f");
  if (/ies$/.test(word)) return word.replace(/ies$/, "y");
  if (/(?:ch|sh|ss|x)es$/.test(word)) return word.replace(/es$/, "");
  if (/[^s]s$/.test(word) && word.length > 3) return word.slice(0, -1);
  return word;
}

interface Portion {
  amount: number;
  modifier: string;
  grams: number;
  seq: number;
}

/** A portion's piece word and size: "stalk, medium (…)" → stalk, medium. */
function pieceOf(modifier: string): { word: string; size: string } | null {
  const text = modifier.toLowerCase().replace(/\(.*$/, "").trim();
  const [head, ...rest] = text.split(",");
  const words = head.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  let word = words[0];
  if (word === "extra" && words[1]) word = `extra ${words[1]}`;
  word = singular(word);
  if (NOT_PIECES.test(word.split(" ")[0]) || !/^[a-z][a-z ]*$/.test(word)) {
    return null;
  }
  const size = /\b(small|medium|large)\b/.exec(rest.join(","))?.[1] ?? "";
  return { word, size };
}

function eachOf(portions: readonly Portion[]): Record<string, number> {
  const best = new Map<string, { grams: number; rank: number; seq: number }>();
  for (const portion of portions) {
    if (!(portion.amount > 0) || !(portion.grams > 0)) continue;
    const piece = pieceOf(portion.modifier);
    if (!piece) continue;
    const rank = SIZE_PREFERENCE.indexOf(piece.size);
    const grams = round(portion.grams / portion.amount, 1);
    const had = best.get(piece.word);
    if (!had || rank < had.rank) {
      best.set(piece.word, { grams, rank, seq: had?.seq ?? portion.seq });
    }
  }
  return Object.fromEntries(
    [...best]
      .sort((a, b) => a[1].seq - b[1].seq)
      .map(([word, { grams }]) => [word, grams]),
  );
}

/**
 * A cup's weight (Da5): a plain "cup", then a fluid one ("cup (8 fl oz)"),
 * then any other cup but a whipped one, then tablespoons, fluid ounces and
 * teaspoons scaled up, and a whipped cup only if that is all there is. A
 * whipped cup is air: heavy cream's first cup is "cup, whipped" at 120 g,
 * where by the spoon it is 240 g. (Chopped, sliced and packed cups stay:
 * they are what a recipe means by "1 cup chopped walnuts" or "packed brown
 * sugar", and the keys that name them are mapped on purpose.)
 */
const WHIPPED = /\bwhipped\b/i;

function cupOf(portions: readonly Portion[]): number | undefined {
  const per = (
    re: RegExp,
    cups: number,
    keep: (modifier: string) => boolean = () => true,
  ) => {
    const hit = portions.find(
      (portion) =>
        portion.amount > 0 &&
        re.test(portion.modifier.trim()) &&
        keep(portion.modifier),
    );
    return hit ? round(hit.grams / hit.amount / cups, 1) : undefined;
  };
  const notWhipped = (modifier: string) => !WHIPPED.test(modifier);
  return (
    per(/^cups?$/i, 1) ??
    per(/^cups?\s*\(?\s*(?:8\s*)?fl(?:uid)?\.?\s*oz\b/i, 1) ??
    per(/^cups?\b/i, 1, notWhipped) ??
    per(/^(?:tbsp|tablespoons?)\b/i, 1 / 16) ??
    per(/^fl oz\b/i, 1 / 8) ??
    per(/^(?:tsp|teaspoons?)\b/i, 1 / 48) ??
    per(/^cups?\b/i, 1)
  );
}

async function main() {
  const args = process.argv.slice(2);
  const outAt = args.indexOf("--out");
  const out = resolve(
    outAt >= 0
      ? args[outAt + 1]
      : resolve(__dirname, "../../common/util/nutritionSeed.json"),
  );
  const dir = args.find(
    (arg, index) => !arg.startsWith("--") && (outAt < 0 || index !== outAt + 1),
  );
  if (!dir) {
    console.error(
      "usage: build-nutrition-seed.ts <SR Legacy CSV directory> [--out <file>]",
    );
    process.exit(2);
  }
  const map = seedKeyMap();
  const wanted = new Set<string>();
  for (const row of NUTRITION_SEED_ROWS) {
    if ("fdcId" in row) wanted.add(String(row.fdcId));
    else row.mix.forEach(([id]) => wanted.add(String(id)));
  }

  const names = new Map<string, string>();
  await eachRow(resolve(dir, "food.csv"), (row) => {
    if (wanted.has(row.fdc_id)) names.set(row.fdc_id, row.description);
  });
  const missing = [...wanted].filter((id) => !names.has(id));
  if (missing.length)
    throw new Error(`not in SR Legacy: ${missing.join(", ")}`);

  const amounts = new Map<string, Map<string, number>>();
  await eachRow(resolve(dir, "food_nutrient.csv"), (row) => {
    if (!wanted.has(row.fdc_id)) return;
    const own = amounts.get(row.fdc_id) ?? new Map<string, number>();
    own.set(row.nutrient_id, Number(row.amount));
    amounts.set(row.fdc_id, own);
  });
  const portions = new Map<string, Portion[]>();
  await eachRow(resolve(dir, "food_portion.csv"), (row) => {
    if (!wanted.has(row.fdc_id)) return;
    const list = portions.get(row.fdc_id) ?? [];
    list.push({
      amount: Number(row.amount),
      modifier: row.modifier || row.portion_description,
      grams: Number(row.gram_weight),
      seq: Number(row.seq_num) || list.length,
    });
    portions.set(row.fdc_id, list);
  });

  const usda = new Map<string, { per100g: Per100g; none: Nutrient[] }>();
  for (const id of wanted) {
    const own = amounts.get(id) ?? new Map<string, number>();
    const per100g = {} as Per100g;
    const none: Nutrient[] = [];
    for (const nutrient of NUTRIENTS) {
      const value = NUTRIENT_IDS[nutrient]
        .map((nid) => own.get(nid))
        .find((amount) => amount !== undefined && Number.isFinite(amount));
      if (value === undefined) none.push(nutrient);
      per100g[nutrient] = value ?? 0;
    }
    /* Carbohydrate is "by difference": USDA's sugars can pass it a little
     * (buttermilk's 5.4 g of 4.8 g). A label never shows more. */
    per100g.sugars = Math.min(per100g.sugars, per100g.carbs);
    per100g.fiber = Math.min(per100g.fiber, per100g.carbs);
    const alcohol = own.get(ALCOHOL_ID);
    if (alcohol) per100g.alcohol = alcohol;
    usda.set(id, { per100g, none });
  }

  const foods: Record<string, SeedFoodFacts> = {};
  const idOf = new Map<SeedRow, string>();
  for (const row of NUTRITION_SEED_ROWS) {
    if ("fdcId" in row) {
      const id = String(row.fdcId);
      idOf.set(row, id);
      if (foods[id]) continue;
      const { per100g, none } = usda.get(id)!;
      const own = portions.get(id) ?? [];
      const each = { ...row.each, ...eachOf(own), ...row.each };
      const cup = cupOf(own);
      foods[id] = {
        name: names.get(id)!,
        fdcId: row.fdcId,
        per100g: rounded(per100g),
        ...(Object.keys(each).length ? { each } : {}),
        ...(row.usual ? { usual: row.usual } : {}),
        ...(cup ? { cup } : {}),
        ...(none.length ? { none } : {}),
      };
    } else {
      const id = `mix:${row.keys[0].replace(/\s+/g, "-")}`;
      idOf.set(row, id);
      const total = row.mix.reduce((sum, [, share]) => sum + share, 0);
      if (Math.abs(total - 1) > 1e-9) {
        throw new Error(`${row.name}: shares add to ${total}`);
      }
      const per100g = {} as Per100g;
      const none = new Set<Nutrient>();
      for (const nutrient of NUTRIENTS) {
        per100g[nutrient] = row.mix.reduce(
          (sum, [fdc, share]) =>
            sum + share * usda.get(String(fdc))!.per100g[nutrient],
          0,
        );
      }
      const alcohol = row.mix.reduce(
        (sum, [fdc, share]) =>
          sum + share * (usda.get(String(fdc))!.per100g.alcohol ?? 0),
        0,
      );
      if (alcohol) per100g.alcohol = alcohol;
      for (const [fdc] of row.mix) {
        usda.get(String(fdc))!.none.forEach((nutrient) => none.add(nutrient));
      }
      const cup = cupOf(portions.get(String(row.mix[0][0])) ?? []);
      foods[id] = {
        name: row.name,
        mix: row.mix,
        per100g: rounded(per100g),
        ...(cup ? { cup } : {}),
        ...(none.size ? { none: [...none] } : {}),
      };
    }
  }

  const keys: Record<string, string> = {};
  for (const key of [...map.keys()].sort())
    keys[key] = idOf.get(map.get(key)!)!;

  const file: NutritionSeedFile = {
    source:
      "USDA FoodData Central, SR Legacy (April 2018), public domain; keys by common/util/nutritionSeedMap.ts",
    foods,
    keys,
  };
  /* One line a food and a key: small, and a diff says what moved. */
  const body = [
    "{",
    `  "source": ${JSON.stringify(file.source)},`,
    '  "foods": {',
    Object.entries(foods)
      .map(([id, food]) => `    ${JSON.stringify(id)}: ${JSON.stringify(food)}`)
      .join(",\n"),
    "  },",
    '  "keys": {',
    Object.entries(keys)
      .map(([key, id]) => `    ${JSON.stringify(key)}: ${JSON.stringify(id)}`)
      .join(",\n"),
    "  }",
    "}",
    "",
  ].join("\n");
  await writeFile(out, body);

  const blanks = new Map<Nutrient, number>();
  for (const food of Object.values(foods)) {
    for (const nutrient of food.none ?? []) {
      blanks.set(nutrient, (blanks.get(nutrient) ?? 0) + 1);
    }
  }
  const outliers = Object.values(foods).filter(
    (food) => !energyAgrees(food.per100g),
  );
  console.log(
    `${out}: ${Object.keys(foods).length} foods, ${Object.keys(keys).length} keys, ${(Buffer.byteLength(body) / 1024).toFixed(1)} KB`,
  );
  console.log(
    `blank in SR Legacy (counted as 0): ${[...blanks].map(([n, c]) => `${n} ${c}`).join(", ") || "none"}`,
  );
  console.log(
    `energy off the macros by more than 20%: ${outliers.length}${outliers.length ? `\n  ${outliers.map((food) => `${food.name}: ${food.per100g.kcal} vs ${Math.round(energyOfMacros(food.per100g))}`).join("\n  ")}` : ""}`,
  );
}

void main();
