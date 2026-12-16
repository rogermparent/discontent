// @vitest-environment node
//
// Epic 65, 65d (Roger on 60's c01, "Ship USDA's weights as built-ins"): a
// kind whose own SR Legacy row states a piece or cup weight that differs
// from the plain name's counts by it, for everyone, wherever the kind is
// counted — chosen in Settings or named on the line — and a weight of the
// person's for that kind still wins (60c). The built-in kinds (skinless,
// red, whole…) never change. No model; no content repository.

import { describe, expect, it } from "vitest";

import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  KIND_WEIGHTS_USDA,
  NUTRITION_SEED,
  builtInNutritionOf,
  kindOfWeightKey,
  kindPieceWords,
  kindWeightsBuiltIn,
  nutritionTableOf,
  usdaKindWeights,
} from "recipe-website-common/util/nutritionBank";
import {
  PLAIN_NAMES,
  plainNameById,
  plainOptionOf,
} from "recipe-website-common/util/nutritionPlainNames";
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import { nutritionDefaultRows } from "../websites/recipe-website/editor/controller/curation/conversions";

const stored = (text: string) => createIngredient(text)!.ingredient;
const grams = gramsTableOf();
const seed = nutritionTableOf();

function counted(
  nutrition: ReturnType<typeof nutritionTableOf>,
  lines: string[],
) {
  return recipeNutrition(
    {
      recipeYield: "1 serving",
      ingredients: lines.map((line) => ({ ingredient: stored(line) })),
    },
    { grams, nutrition },
  ).lines.map((line) => ({
    grams: line.grams,
    why: line.why,
    yourWeight: line.yourWeight ?? false,
  }));
}

describe("USDA's own weights for a kind (65d)", () => {
  it("ships Roger's three pieces, and cups only where the seed's row states one", () => {
    expect(KIND_WEIGHTS_USDA).toMatchObject({
      "chicken thigh/with skin": { each: { thigh: 193 } },
      "chicken breast/with skin": { each: { breast: 145 } },
      "bell pepper/yellow": { each: { large: 186 } },
      "milk/skim": { cup: 245 },
      "cream/half-and-half": { cup: 242 },
      "cream cheese/low fat": { cup: 240 },
      "cream cheese/fat free": { cup: 288 },
    });
    expect(Object.keys(KIND_WEIGHTS_USDA)).toHaveLength(7);
  });

  it("is never invented: each figure is the kind's own seed row's, but the bone-removed half breast", () => {
    for (const [key, weights] of Object.entries(KIND_WEIGHTS_USDA)) {
      const kind = kindOfWeightKey(key);
      expect(kind, key).toBeDefined();
      const row = NUTRITION_SEED.foods[String(kind!.option.fdcId)];
      expect(row, key).toBeDefined();
      if (weights.cup !== undefined) expect(row.cup, key).toBe(weights.cup);
      expect(weights.usda).toMatch(
        new RegExp(`^SR Legacy ${kind!.option.fdcId}, `),
      );
    }
    expect(NUTRITION_SEED.foods["172385"].each).toEqual({ thigh: 193 });
    /* SR Legacy calls the large yellow pepper "pepper, large". */
    expect(NUTRITION_SEED.foods["169383"].each).toMatchObject({ pepper: 186 });
    /* The seed's 174 g is USDA's other half breast (87 g "yield from 1 lb"
     * × 2); 145 g is the row's own "½ breast, bone removed". */
    expect(NUTRITION_SEED.foods["171474"].each).toEqual({ breast: 174 });
  });

  it("is a kind's only, never a built-in kind's, and only by words the plain name is weighed by", () => {
    for (const key of Object.keys(KIND_WEIGHTS_USDA)) {
      const { name, option } = kindOfWeightKey(key)!;
      expect(option.id, key).not.toBe(name.builtIn);
      for (const word of Object.keys(KIND_WEIGHTS_USDA[key].each ?? {})) {
        expect(kindPieceWords(name, option), key).toContain(word);
      }
    }
    /* So the plain names' keys, counted as built in, are as they were. */
    for (const name of PLAIN_NAMES) {
      for (const key of name.keys) {
        const facts = seed.get(key);
        const row = builtInNutritionOf(key);
        if (!facts || !row) continue;
        expect(facts.each, key).toEqual(row.each);
      }
    }
  });

  it("counts a line naming the kind by USDA's weight, for everyone", () => {
    expect(
      counted(seed, [
        "2 skin-on chicken thighs",
        "2 chicken thighs",
        "2 skin-on chicken breasts",
        "2 chicken breasts",
      ]),
    ).toEqual([
      { grams: 386, why: "2 × thigh, 193 g each", yourWeight: false },
      { grams: 298, why: "2 × thigh, 149 g each", yourWeight: false },
      { grams: 290, why: "2 × breast, 145 g each", yourWeight: false },
      { grams: 348, why: "2 × breast, 174 g each", yourWeight: false },
    ]);
  });

  it("counts a chosen kind's plain line by it, word by word; another kind named keeps its own", () => {
    const table = nutritionTableOf([], {
      "bell pepper": "yellow",
      "chicken thigh": "with skin",
    });
    expect(
      counted(table, [
        "1 large bell pepper",
        "1 medium bell pepper",
        "2 chicken thighs",
        "2 skinless chicken thighs",
      ]).map((line) => line.grams),
    ).toEqual([186, 119, 386, 298]);
    expect(table.get("bell pepper")).toMatchObject({
      from: "usda:169383",
      each: { large: 186, medium: 119, small: 74, ring: 10 },
      cup: 149,
    });
    /* A built-in cup is the seed's, after the grams bank, as ever. */
    expect(nutritionTableOf([], { milk: "skim" }).get("milk")?.cup).toBe(245);
  });

  it("a weight of the person's for the kind still wins (60c)", () => {
    const table = nutritionTableOf(
      [],
      {},
      { "chicken thigh/with skin": { each: { thigh: 210 } } },
    );
    expect(counted(table, ["2 skin-on chicken thighs"])).toEqual([
      {
        grams: 420,
        why: "2 × thigh, 210 g each (your weight)",
        yourWeight: true,
      },
    ]);
  });

  it("is today's weight in Settings › Weights, marked as USDA's", () => {
    const plain = plainNameById("chicken thigh")!;
    const withSkin = plainOptionOf(plain, "with skin")!;
    expect(kindWeightsBuiltIn(plain, withSkin)).toEqual({
      each: { thigh: 193 },
    });
    expect(usdaKindWeights("chicken thigh", "skinless")).toBeUndefined();
    const rows = nutritionDefaultRows();
    const thigh = rows.find((row) => row.name === "chicken thigh")!;
    expect(thigh.kinds).toEqual([
      {
        id: "skinless",
        label: "Skinless",
        pieces: [{ word: "thigh", today: 149 }],
        cup: {},
      },
      {
        id: "with skin",
        label: "With skin",
        pieces: [{ word: "thigh", today: 193, usda: true }],
        cup: {},
        usda: "SR Legacy 172385, 1 thigh with skin",
      },
    ]);
    const pepper = rows.find((row) => row.name === "bell pepper")!;
    expect(pepper.kinds.find((kind) => kind.id === "yellow")).toMatchObject({
      pieces: [
        { word: "large", today: 186, usda: true },
        { word: "medium", today: 119 },
        { word: "small", today: 74 },
        { word: "ring", today: 10 },
      ],
      usda: "SR Legacy 169383, 1 pepper, large (a yellow one)",
    });
  });

  it("reaches a line naming the kind, and its own key's row; orange keeps its row's own (65d review)", () => {
    expect(
      counted(seed, [
        "1 large yellow bell pepper",
        "1 large orange bell pepper",
        "1 large bell pepper",
      ]),
    ).toEqual([
      { grams: 186, why: "1 × large, 186 g each", yourWeight: false },
      /* SR Legacy 169383 weighs a yellow pepper: an orange one is the
       * row's own "pepper" (58a's stand-in), never USDA's large. */
      { grams: 186, why: "1 × pepper, 186 g each", yourWeight: false },
      { grams: 164, why: "1 × large, 164 g each", yourWeight: false },
    ]);
    expect(seed.get("yellow bell pepper")?.each).toMatchObject({
      large: 186,
      pepper: 186,
    });
    expect(seed.get("orange bell pepper")?.each).not.toHaveProperty("large");
    /* The person's weight for the kind still counts first, on both keys. */
    const yours = nutritionTableOf(
      [],
      {},
      { "bell pepper/yellow": { each: { large: 200 } } },
    );
    expect(
      counted(yours, ["1 large yellow bell pepper"]).map((line) => line.why),
    ).toEqual(["1 × large, 200 g each (your weight)"]);
    expect(yours.get("yellow bell pepper")?.each?.large).toBe(200);
  });
});
