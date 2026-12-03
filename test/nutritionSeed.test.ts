// Epic 58, 58a: the nutrition bank's built-in seed — USDA SR Legacy rows,
// chosen per key by `nutritionSeedMap.ts` and written into
// `nutritionSeed.json` by `editor/scripts/build-nutrition-seed.ts`. The JSON
// is checked against the map it was built from, the most-used keys of the
// collection are in it, and its values are sane. Pure.

import { describe, expect, it } from "vitest";

import { BUILT_IN_GRAMS } from "recipe-website-common/util/gramsChart";
import { gramsKeyOf } from "recipe-website-common/util/gramsBank";
import {
  NUTRIENTS,
  NUTRITION_SEED,
  builtInNutritionOf,
  checkNutrients,
  energyAgrees,
  energyOfMacros,
} from "recipe-website-common/util/nutritionBank";
import {
  NUTRITION_SEED_ROWS,
  NUTRITION_SEED_SKIPPED,
  seedKeyMap,
} from "recipe-website-common/util/nutritionSeedMap";
import { PLAIN_NAMES } from "recipe-website-common/util/nutritionPlainNames";

/**
 * The 50 most-used ingredient keys of Roger's collection (counted read-only
 * on 2026-12-02, `gramsKeyOf` over every ingredient line; 58a's brief: all of
 * them must be in the seed).
 */
const TOP_50_KEYS = [
  "salt",
  "granulated sugar",
  "unsalted butter",
  "egg",
  "all purpose flour",
  "water",
  "vanilla extract",
  "lemon juice",
  "milk",
  "ground cinnamon",
  "light brown sugar",
  "kosher salt",
  "ground black pepper",
  "olive oil",
  "black pepper",
  "lime juice",
  "baking powder",
  "minced garlic",
  "heavy cream",
  "butter",
  "baking soda",
  "chopped onion",
  "powdered sugar",
  "honey",
  "garlic powder",
  "extra virgin olive oil",
  "maple syrup",
  "vegetable oil",
  "chicken broth",
  "table salt",
  "soy sauce",
  "soda water",
  "dijon mustard",
  "ground cumin",
  "ground nutmeg",
  "simple syrup",
  "egg yolk",
  "brown sugar",
  "dried oregano",
  "cream cheese",
  "minced garlic clove",
  "vodka",
  "chili powder",
  "chopped cilantro",
  "cornstarch",
  "sour cream",
  "gin",
  "grated parmesan cheese",
  "ground ginger",
  "garlic",
];

/** Grams-chart keys SR Legacy has nothing close to (58a Results). */
const CHART_KEYS_LEFT_OUT = [
  "blueberry juice",
  "coconut flour",
  "cookie butter",
  "guava paste",
  "lemon curd",
  "mascarpone cheese",
  "matcha powder",
];

const map = seedKeyMap();

describe("the seed file", () => {
  it("has every key of the map, each pointing at its row", () => {
    expect(Object.keys(NUTRITION_SEED.keys).sort()).toEqual(
      [...map.keys()].sort(),
    );
    for (const [key, row] of map) {
      const id = NUTRITION_SEED.keys[key];
      if ("fdcId" in row) {
        expect(id, key).toBe(String(row.fdcId));
        expect(NUTRITION_SEED.foods[id].fdcId, key).toBe(row.fdcId);
      } else {
        expect(NUTRITION_SEED.foods[id].mix, key).toEqual(row.mix);
        expect(NUTRITION_SEED.foods[id].name).toBe(row.name);
      }
    }
  });

  it("has no food no key points at but a plain name's kind (59a)", () => {
    const used = new Set([
      ...Object.values(NUTRITION_SEED.keys),
      ...PLAIN_NAMES.flatMap((name) =>
        name.options.flatMap((option) =>
          option.fdcId ? [String(option.fdcId)] : [],
        ),
      ),
    ]);
    expect(
      Object.keys(NUTRITION_SEED.foods).filter((id) => !used.has(id)),
    ).toEqual([]);
    /* 85/15 ground beef has no key of its own: "85/15 ground beef" keys as the plain name. */
    expect(NUTRITION_SEED.foods["171796"]?.name).toMatch(/85% lean/);
  });

  it("has the 400–600 most-used keys' worth, and all of the top 50", () => {
    expect(map.size).toBeGreaterThanOrEqual(400);
    expect(TOP_50_KEYS.filter((key) => !builtInNutritionOf(key))).toEqual([]);
  });

  it("has every key of the grams chart but the few USDA has nothing for", () => {
    const missing = Object.keys(BUILT_IN_GRAMS).filter(
      (key) => !builtInNutritionOf(key),
    );
    expect(missing.sort()).toEqual(CHART_KEYS_LEFT_OUT);
  });

  it("keys each as a typed line keys it", () => {
    /* The chart's own house keys a typed line folds into another. */
    const folded = new Set(["whole milk", "whipping cream"]);
    for (const key of map.keys()) {
      if (folded.has(key)) continue;
      expect(gramsKeyOf(`1 cup ${key}`), key).toBe(key);
    }
  });

  it("never maps a skipped key", () => {
    for (const key of NUTRITION_SEED_SKIPPED) expect(map.has(key)).toBe(false);
  });

  it("mixes add up to the whole", () => {
    for (const row of NUTRITION_SEED_ROWS) {
      if ("mix" in row) {
        const total = row.mix.reduce((sum, [, share]) => sum + share, 0);
        expect(total, row.name).toBeCloseTo(1, 9);
      }
    }
  });
});

describe("the seed's values", () => {
  const foods = Object.values(NUTRITION_SEED.foods);

  it("has every nutrient, none negative or past its range", () => {
    for (const food of foods) {
      for (const nutrient of NUTRIENTS) {
        expect(typeof food.per100g[nutrient], `${food.name} ${nutrient}`).toBe(
          "number",
        );
      }
      const checked = checkNutrients(food.per100g);
      /* Only the energy check may fail a USDA row (below) — and lard, at
       * 902 kcal, D7's 900 for a person's or the model's entry. */
      if (!checked.ok) {
        expect(checked.problems.join("; "), food.name).toMatch(
          food.name === "Lard"
            ? /^calories over 900/
            : /^\d+ kcal is not within 20%/,
        );
      }
    }
  });

  it("agrees with 4P + 4C + 9F for most rows; the outliers are vinegars, cocoa, bran", () => {
    const outliers = foods.filter((food) => !energyAgrees(food.per100g));
    /* Acetic acid, the fibre of cocoa, bran and the dried spices, and baking
     * powder's leavening salts carry energy (or none) the 4/4/9 sum doesn't
     * see. Judged against the stated kcal (Da9): 14 of 401 rows, cloves and
     * dill weed among them since 58a's review. */
    for (const food of outliers) {
      expect(
        food.name,
        `${food.per100g.kcal} vs ${energyOfMacros(food.per100g)}`,
      ).toMatch(
        /Vinegar|Cocoa|bran|allspice|cloves|dill weed|baking powder|Lime/,
      );
    }
    expect(outliers.length / foods.length).toBeLessThan(0.05);
  });

  it("knows what an egg, a clove of garlic and a stick of butter weigh", () => {
    expect(builtInNutritionOf("egg")).toMatchObject({
      each: expect.objectContaining({ large: 50, medium: 44 }),
      usual: "large",
    });
    expect(builtInNutritionOf("garlic")?.each).toMatchObject({ clove: 3 });
    expect(builtInNutritionOf("unsalted butter")?.each).toMatchObject({
      stick: 113,
    });
    expect(builtInNutritionOf("chicken broth")?.cup).toBe(249);
    /* Heavy cream's first USDA cup is "cup, whipped" (120 g): a whipped cup
     * is skipped for the spoons' 240 g (58a's review). */
    expect(builtInNutritionOf("heavy cream")?.cup).toBe(240);
    expect(builtInNutritionOf("cream")?.cup).toBe(240);
  });

  it("gives each piece a weight within reason", () => {
    for (const food of foods) {
      for (const [size, grams] of Object.entries(food.each ?? {})) {
        expect(grams, `${food.name}: ${size}`).toBeGreaterThan(0);
        expect(grams, `${food.name}: ${size}`).toBeLessThan(10_000);
      }
    }
  });

  it("carries alcohol where a spirit has it", () => {
    const vodka = builtInNutritionOf("vodka")!;
    expect(vodka.per100g.alcohol).toBeGreaterThan(30);
    expect(energyAgrees(vodka.per100g)).toBe(true);
  });
});
