// 58c: a source page's own nutrition label — the reader of schema.org
// strings, the block's checks, the import's mapping (and what the model's
// paths leave out), the form's hidden field, and the backfill report's
// pure parts. No real model, no network.

import { describe, expect, it } from "vitest";

import {
  LABELS_DIFFER,
  checkPageNutrition,
  labelDifference,
  pageNutritionFromText,
  pageNutritionOf,
  atwaterKcal,
  readNutrientValue,
  resolveAmbiguous,
  type PageNutrition,
} from "recipe-website-common/util/pageNutrition";
import {
  mapRecipeNodes,
  mapRecipePage,
  parseRecipePage,
} from "recipe-website-common/util/importRecipeData";
import type { Recipe } from "recipe-website-common/controller/types";
import { mergeExtraction } from "../websites/recipe-website/editor/controller/llm/importWithLlm";
import { mergeReadings } from "../websites/recipe-website/editor/controller/llm/mergeReadings";
import { toDraft } from "../websites/recipe-website/editor/controller/curation/inspect";
import {
  RecipeInputSchema,
  RecipePatchSchema,
} from "../websites/recipe-website/editor/controller/curation/schema";
import parseRecipeFormData from "../websites/recipe-website/editor/controller/parseFormData";
import {
  candidatesOf,
  compareRow,
  quantile,
  sampleCandidates,
  spreadOf,
  summarize,
  type Candidate,
  type Row,
} from "../websites/recipe-website/editor/scripts/nutritionFromSources";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import { nutritionTableOf } from "recipe-website-common/util/nutritionBank";

const READ_AT = 1_764_700_000_000;

/** Katsudon's block, as Just One Cookbook's WPRM card publishes it. */
const KATSUDON_NUTRITION = {
  "@type": "NutritionInformation",
  calories: "855 kcal",
  carbohydrateContent: "55 g",
  proteinContent: "48 g",
  fatContent: "45 g",
  saturatedFatContent: "30 g",
  transFatContent: "1 g",
  cholesterolContent: "455 mg",
  sodiumContent: "1307 mg",
  fiberContent: "2 g",
  sugarContent: "11 g",
  unsaturatedFatContent: "13 g",
  servingSize: "1 serving",
};

const KATSUDON_LABEL: PageNutrition = {
  source: "page",
  perServing: {
    kcal: 855,
    fat: 45,
    satFat: 30,
    transFat: 1,
    unsatFat: 13,
    cholesterol: 455,
    sodium: 1307,
    carbs: 55,
    fiber: 2,
    sugars: 11,
    protein: 48,
  },
  servingSize: "1 serving",
  readAt: READ_AT,
};

describe("readNutrientValue: schema.org strings in 58a's units", () => {
  it.each([
    ["250 kcal", "kcal", 250],
    ["250 calories", "kcal", 250],
    ["200 Calories", "kcal", 200],
    ["250", "kcal", 250],
    [250, "kcal", 250],
    ["1046 kJ", "kcal", 250],
    ["9 g", "g", 9],
    ["9g", "g", 9],
    ["9 grams", "g", 9],
    ["1.5g", "g", 1.5],
    [".5 g", "g", 0.5],
    ["2,5 g", "g", 2.5],
    ["9 g (14%)", "g", 9],
    ["320mg", "mg", 320],
    ["1,200 mg", "mg", 1200],
    /* A unit of the same kind is converted. */
    ["0.4 g", "mg", 400],
    ["0.125 mg", "mg", 0.13],
    ["1.5 mg", "mg", 1.5],
    ["1.25 g", "g", 1.25],
    ["450 mg", "g", 0.45],
    ["150mcg", "mg", 0.15],
    /* 59b (c03): a bound is half of it — "<1 g" is 0.5 g. */
    ["<1 g", "g", 0.5],
    ["&lt;1 g", "g", 0.5],
    ["< 1 g", "g", 0.5],
    ["less than 1 g", "g", 0.5],
    ["Less than 1g", "g", 0.5],
    ["under 1g", "g", 0.5],
    ["<5 mg", "mg", 2.5],
    ["< 0.5 g", "g", 0.25],
    /* A decimal comma reads as before. */
    ["1,5 g", "g", 1.5],
    /* Grams were never ambiguous: "1.200 g" is 1.2 g. */
    ["1.200 g", "g", 1.2],
  ] as const)("%j as %s is %d", (raw, unit, expected) => {
    expect(readNutrientValue(raw, unit)).toBe(expected);
  });

  it.each([
    ["<0 g", "g"],
    ["1/2 g", "g"],
    ["a pinch", "g"],
    ["-5 g", "g"],
    ["", "g"],
    ["10 oz", "g"],
    /* A share of the daily value, not an amount. */
    ["13 %DV", "g"],
    ["100 %", "g"],
    ["13 % DV", "mg"],
    /* "1.200 mg" or "1.200 kcal" alone is either: only the block can
       settle it, by the label's other values (59b, `pageNutritionOf`), so
       a value by itself doesn't read. Nor does a bound on an ambiguous
       number. */
    ["1.200 mg", "mg"],
    ["1.200 kcal", "kcal"],
    ["1.250", "kcal"],
    ["5.021 kJ", "kcal"],
    ["12.500 kcal", "kcal"],
    ["<1.200 mg", "mg"],
    /* Grams of calories: another kind of unit. */
    ["9 g", "kcal"],
    ["250 kcal", "mg"],
    [null, "g"],
    [Number.NaN, "g"],
    [-3, "g"],
    [{ value: 9 }, "g"],
  ] as const)("%j as %s doesn't read", (raw, unit) => {
    expect(readNutrientValue(raw, unit)).toBeUndefined();
  });
});

describe("pageNutritionOf: a JSON-LD block, checked", () => {
  it("reads every nutrient a page states, and its serving size", () => {
    expect(pageNutritionOf(KATSUDON_NUTRITION, READ_AT)).toEqual(
      KATSUDON_LABEL,
    );
  });

  it("drops what doesn't read, keeps the rest", () => {
    expect(
      pageNutritionOf(
        {
          calories: "lots",
          fatContent: "9 g",
          sodiumContent: "<5 mg",
          proteinContent: 12,
        },
        READ_AT,
      ),
    ).toEqual({
      source: "page",
      perServing: { fat: 9, sodium: 2.5, protein: 12 },
      /* 59b: "<5 mg" is read, as half its bound, and marked. */
      lessThan: { sodium: true },
      readAt: READ_AT,
    });
  });

  it('settles a European "1.200" by what a serving can hold (59b, c03)', () => {
    expect(
      pageNutritionOf(
        {
          calories: "1.200 kcal",
          fatContent: "45 g",
          carbohydrateContent: "120 g",
          proteinContent: "60 g",
          sodiumContent: "1.200 mg",
          potassiumContent: "2.500 mg",
          /* 1,200 mg of iron is past its cap: the decimal reading. */
          ironContent: "1.200 mg",
          /* 12,500 mg is past cholesterol's cap: 12.5 mg. */
          cholesterolContent: "12.500 mg",
        },
        READ_AT,
      )?.perServing,
    ).toEqual({
      /* The macros come to 4·120 + 4·60 + 9·45 = 1,125: 1,200 is 7% off. */
      kcal: 1200,
      fat: 45,
      carbs: 120,
      protein: 60,
      sodium: 1200,
      potassium: 2500,
      iron: 1.2,
      cholesterol: 12.5,
    });
    /* On a label that says nothing of a dish, 1.2 mg of sodium could be
       right: it stays unread, as before. */
    expect(
      pageNutritionOf({ sodiumContent: "1.200 mg", fatContent: "1 g" }, READ_AT)
        ?.perServing,
    ).toEqual({ fat: 1 });
    /* A dish by its macros alone (10 g of fat, carbohydrate and protein). */
    expect(
      pageNutritionOf(
        { sodiumContent: "1.200 mg", proteinContent: "12 g" },
        READ_AT,
      )?.perServing,
    ).toEqual({ sodium: 1200, protein: 12 });
    /* Grams of sodium: 1.2 g is 1,200 mg; 1,200 g is past the cap. */
    expect(
      pageNutritionOf({ sodiumContent: "1.200 g", calories: "200" }, READ_AT)
        ?.perServing,
    ).toEqual({ kcal: 200, sodium: 1200 });
  });

  it('settles "1.200 kcal" by the label\'s macros, or drops it (59b review)', () => {
    const MACROS = {
      fatContent: "20 g",
      carbohydrateContent: "40 g",
      proteinContent: "10 g",
    };
    /* 20 g fat, 40 g carbohydrate, 10 g protein come to 380 kcal: neither
       12.5 nor 12,500 is within 30% of it, so it is dropped. */
    expect(atwaterKcal({ fat: 20, carbs: 40, protein: 10 })).toBe(380);
    expect(
      pageNutritionOf({ calories: "12.500 kcal", ...MACROS }, READ_AT)
        ?.perServing,
    ).toEqual({ fat: 20, carbs: 40, protein: 10 });
    /* The closest reading within 30% is taken — a decimal one too. */
    expect(
      pageNutritionOf(
        {
          calories: "1.250 kcal",
          fatContent: "50 g",
          carbohydrateContent: "140 g",
          proteinContent: "45 g",
        },
        READ_AT,
      )?.perServing.kcal,
    ).toBe(1250);
    expect(
      pageNutritionOf(
        {
          calories: "1.200 kcal",
          fatContent: "0 g",
          carbohydrateContent: "0.3 g",
          proteinContent: "0 g",
        },
        READ_AT,
      )?.perServing.kcal,
    ).toBe(1.2);
    /* kJ converted first: 5.021 kJ is 1.2 or 1,200 kcal. */
    expect(
      pageNutritionOf(
        {
          calories: "5.021 kJ",
          fatContent: "50 g",
          carbohydrateContent: "130 g",
          proteinContent: "40 g",
        },
        READ_AT,
      )?.perServing.kcal,
    ).toBe(1200);
    /* 31% off the macros is too far: dropped. */
    expect(
      resolveAmbiguous("kcal", [1.2, 1200], { estimate: 1200 / 1.31 }),
    ).toBe(undefined);
    expect(resolveAmbiguous("kcal", [1.2, 1200], { estimate: 1000 })).toBe(
      1200,
    );
    /* Without all three macros a "1.200 kcal" says nothing either way:
       dropped (Dc5 as before). */
    expect(
      pageNutritionOf({ calories: "1.200 kcal" }, READ_AT),
    ).toBeUndefined();
    expect(
      pageNutritionOf(
        {
          calories: "1.200 kcal",
          fatContent: "45 g",
          carbohydrateContent: "80 g",
        },
        READ_AT,
      )?.perServing,
    ).toEqual({ fat: 45, carbs: 80 });
    expect(resolveAmbiguous("kcal", [1.2, 1200])).toBe(undefined);
  });

  it('drops a "1.200 mg" of cholesterol: neither reading is sure (59b review)', () => {
    /* 1.2 mg and 1,200 mg are both under the cap, and cholesterol is no
       nutrient every dish has (a vegan one has none, six eggs 1,100 mg):
       dropped, even on a dish. */
    expect(
      pageNutritionOf(
        {
          calories: "450",
          fatContent: "20 g",
          cholesterolContent: "1.200 mg",
          sodiumContent: "1.200 mg",
        },
        READ_AT,
      )?.perServing,
    ).toEqual({ kcal: 450, fat: 20, sodium: 1200 });
    expect(
      resolveAmbiguous("cholesterol", [1.2, 1200], { dish: true }),
    ).toBeUndefined();
  });

  it('reads "<1 g" as 0.5, marked, and counts it as 0.5 (59b, c03)', () => {
    const label = pageNutritionOf(
      {
        calories: "90",
        fatContent: "<1 g",
        sugarContent: "less than 1 g",
        carbohydrateContent: "20 g",
      },
      READ_AT,
    );
    expect(label).toEqual({
      source: "page",
      perServing: { kcal: 90, fat: 0.5, carbs: 20, sugars: 0.5 },
      lessThan: { fat: true, sugars: true },
      readAt: READ_AT,
    });
    /* A stored label keeps its marks, for the nutrients it still has. */
    expect(
      checkPageNutrition({
        ...label,
        lessThan: { fat: true, sugars: "yes", sodium: true },
      }),
    ).toEqual({ ...label, lessThan: { fat: true } });
  });

  it("drops a value past its cap, and a part bigger than its whole", () => {
    expect(
      pageNutritionOf(
        {
          calories: "99999 kcal",
          fatContent: "5 g",
          saturatedFatContent: "20 g",
          carbohydrateContent: "10 g",
          sugarContent: "10.4 g",
          fiberContent: "12 g",
        },
        READ_AT,
      )?.perServing,
    ).toEqual({ fat: 5, carbs: 10, sugars: 10.4 });
  });

  it("is no block when nothing reads, or it isn't an object", () => {
    expect(pageNutritionOf({}, READ_AT)).toBeUndefined();
    expect(pageNutritionOf({ calories: "n/a" }, READ_AT)).toBeUndefined();
    expect(pageNutritionOf("250 kcal", READ_AT)).toBeUndefined();
    expect(pageNutritionOf(null, READ_AT)).toBeUndefined();
    expect(pageNutritionOf(undefined, READ_AT)).toBeUndefined();
  });

  it("reads an array for its first block with a value; a number serving size as text", () => {
    expect(
      pageNutritionOf([{}, { calories: 100, servingSize: 1 }], READ_AT),
    ).toEqual({
      source: "page",
      perServing: { kcal: 100 },
      servingSize: "1",
      readAt: READ_AT,
    });
  });

  it("reads one level of array: a deeply nested one is no block, and no overflow", () => {
    let deep: unknown[] = [{ calories: 100 }];
    for (let i = 0; i < 20_000; i++) deep = [deep];
    expect(pageNutritionOf(deep, READ_AT)).toBeUndefined();
    expect(pageNutritionOf([[{ calories: 100 }]], READ_AT)).toBeUndefined();
  });

  it("drops the fat's parts when together they pass the fat", () => {
    expect(
      pageNutritionOf(
        {
          fatContent: "10 g",
          saturatedFatContent: "6 g",
          transFatContent: "3 g",
          unsaturatedFatContent: "6 g",
        },
        READ_AT,
      )?.perServing,
    ).toEqual({ fat: 10 });
    expect(
      pageNutritionOf(
        {
          fatContent: "10 g",
          saturatedFatContent: "4 g",
          unsaturatedFatContent: "6 g",
        },
        READ_AT,
      )?.perServing,
    ).toEqual({ fat: 10, satFat: 4, unsatFat: 6 });
  });

  it("drops a serving size too long to be one", () => {
    const read = pageNutritionOf(
      { calories: "100", servingSize: "x".repeat(81) },
      READ_AT,
    );
    expect(read).toEqual({
      source: "page",
      perServing: { kcal: 100 },
      readAt: READ_AT,
    });
  });
});

describe("checkPageNutrition: a stored or posted label", () => {
  it("keeps a label as it was", () => {
    expect(checkPageNutrition(structuredClone(KATSUDON_LABEL))).toEqual(
      KATSUDON_LABEL,
    );
  });

  it("drops unknown keys and bad values", () => {
    expect(
      checkPageNutrition({
        source: "page",
        perServing: { kcal: 100, foo: 3, fat: -1, sugars: "4", iron: 1e9 },
        readAt: 3,
        extra: true,
      }),
    ).toEqual({ source: "page", perServing: { kcal: 100 }, readAt: 3 });
  });

  it("is none for anything else", () => {
    for (const raw of [
      undefined,
      null,
      "page",
      { ...KATSUDON_LABEL, source: "model" },
      { ...KATSUDON_LABEL, readAt: undefined },
      { ...KATSUDON_LABEL, readAt: -1 },
      { ...KATSUDON_LABEL, readAt: 1e308 },
      { ...KATSUDON_LABEL, readAt: Date.now() + 2 * 24 * 3600 * 1000 },
      { ...KATSUDON_LABEL, perServing: [] },
      { ...KATSUDON_LABEL, perServing: { kcal: -5 } },
    ]) {
      expect(checkPageNutrition(raw)).toBeUndefined();
    }
  });

  it("reads the form's hidden field: JSON, or none", () => {
    expect(pageNutritionFromText(JSON.stringify(KATSUDON_LABEL))).toEqual(
      KATSUDON_LABEL,
    );
    expect(pageNutritionFromText("")).toBeUndefined();
    expect(pageNutritionFromText(undefined)).toBeUndefined();
    expect(pageNutritionFromText("{not json")).toBeUndefined();
    expect(pageNutritionFromText('{"source":"model"}')).toBeUndefined();
  });
});

describe("labelDifference: never settled for one", () => {
  it("says how far apart, as a share of the page's", () => {
    expect(labelDifference(250, 300)).toEqual({
      page: 250,
      worked: 300,
      ratio: 0.2,
      differs: false,
    });
    expect(labelDifference(250, 320)?.differs).toBe(true);
    expect(labelDifference(400, 280)).toMatchObject({
      ratio: -0.3,
      differs: true,
    });
    expect(LABELS_DIFFER).toBe(0.25);
  });

  it("is none without both, or with a page's 0", () => {
    expect(labelDifference(undefined, 300)).toBeUndefined();
    expect(labelDifference(250, undefined)).toBeUndefined();
    expect(labelDifference(0, 300)).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* The import                                                          */
/* ------------------------------------------------------------------ */

const URL_ = "https://www.example.com/recipes/katsudon/";

function pageHtml(nodes: Record<string, unknown>[]): string {
  return [
    "<html><head>",
    ...nodes.map(
      (node) =>
        `<script type="application/ld+json">${JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Recipe",
          ...node,
        })}</script>`,
    ),
    "</head><body></body></html>",
  ].join("");
}

const KATSUDON_NODE = {
  name: "Katsudon",
  recipeYield: ["2"],
  recipeIngredient: ["2 pork loin chops", "2 large eggs"],
  recipeInstructions: [{ text: "Fry the pork." }, { text: "Simmer with egg." }],
  nutrition: KATSUDON_NUTRITION,
};

describe("the import keeps the page's label (mapRecipePage)", () => {
  it("maps a Recipe node's nutrition, read when the page was", () => {
    const mapped = mapRecipePage(
      URL_,
      parseRecipePage(pageHtml([KATSUDON_NODE]), URL_),
      { now: READ_AT },
    );
    expect(mapped?.nutrition).toEqual(KATSUDON_LABEL);
  });

  it("maps none when the page states none, or none that reads", () => {
    const { nutrition: _n, ...bare } = KATSUDON_NODE;
    void _n;
    for (const node of [bare, { ...bare, nutrition: { calories: "n/a" } }]) {
      const mapped = mapRecipePage(
        URL_,
        parseRecipePage(pageHtml([node]), URL_),
      );
      expect(mapped).toBeDefined();
      expect(mapped).not.toHaveProperty("nutrition");
    }
  });

  it("gives each of a page's own recipes its own label (38c)", () => {
    const sauce = {
      name: "Katsu sauce",
      recipeIngredient: ["2 tbsp ketchup", "1 tbsp Worcestershire"],
      recipeInstructions: [{ text: "Stir." }],
      nutrition: { calories: "40 kcal", sodiumContent: "300 mg" },
    };
    const several = mapRecipeNodes(
      URL_,
      parseRecipePage(pageHtml([KATSUDON_NODE, sauce]), URL_),
    );
    expect(several?.map((recipe) => recipe.nutrition?.perServing)).toEqual([
      KATSUDON_LABEL.perServing,
      { kcal: 40, sodium: 300 },
    ]);
  });

  it("a model's reading keeps the page's label and never makes one", () => {
    const mapped = mapRecipePage(
      URL_,
      parseRecipePage(pageHtml([KATSUDON_NODE]), URL_),
      { now: READ_AT },
    );
    const extracted = {
      name: "Katsudon",
      ingredients: [{ ingredient: "2 pork chops" }],
      instructions: [{ text: "Fry." }],
      /* As if a reading had carried one: it is never taken. */
      nutrition: { ...KATSUDON_LABEL, perServing: { kcal: 1 } },
    };
    expect(mergeExtraction(mapped, extracted).recipe.nutrition).toEqual(
      KATSUDON_LABEL,
    );
    expect(mergeExtraction(undefined, extracted).recipe).not.toHaveProperty(
      "nutrition",
    );
  });

  it("several parts merged into one carry none (36e's Import as one)", () => {
    const merged = mergeReadings([
      { recipe: { name: "Pork", nutrition: KATSUDON_LABEL } },
      { recipe: { name: "Sauce" } },
    ]);
    expect(merged).not.toHaveProperty("nutrition");
  });

  it("a draft carries the label's values, and the write schemas take them to check (59b)", () => {
    const mapped = mapRecipePage(
      URL_,
      parseRecipePage(pageHtml([KATSUDON_NODE]), URL_),
    )!;
    const draft = toDraft(mapped);
    expect(draft.nutrition).toEqual({
      source: "page",
      perServing: KATSUDON_LABEL.perServing,
      servingSize: "1 serving",
    });
    /* The draft is create-ready. */
    expect(
      RecipeInputSchema.safeParse({ ...draft, name: "Katsudon" }).success,
    ).toBe(true);
    /* `recipe_get`'s label can be sent back as it is. */
    expect(
      RecipePatchSchema.safeParse({
        nutrition: { ...KATSUDON_LABEL, lessThan: { fat: true } },
      }).success,
    ).toBe(true);
    /* Strict otherwise: no empty label, no unknown nutrient, no null. */
    for (const nutrition of [
      null,
      { perServing: {} },
      { perServing: { kcal: 100, zinc: 3 } },
      { perServing: { kcal: -1 } },
      { source: "model", perServing: { kcal: 100 } },
      { perServing: { kcal: 100 }, extra: true },
    ]) {
      expect(RecipePatchSchema.safeParse({ nutrition }).success).toBe(false);
    }
  });
});

describe("the form's hidden field (parseRecipeFormData)", () => {
  function post(fields: Record<string, string>) {
    const data = new FormData();
    data.set("name", "Katsudon");
    for (const [key, value] of Object.entries(fields)) data.set(key, value);
    const parsed = parseRecipeFormData(data);
    expect(parsed.success).toBe(true);
    return parsed.data!;
  }

  it("reads the label posted as JSON", () => {
    expect(
      post({ nutrition: JSON.stringify(KATSUDON_LABEL) }).nutrition,
    ).toEqual(KATSUDON_LABEL);
  });

  it("none posted, or none that checks, is no label and no error", () => {
    expect(post({}).nutrition).toBeUndefined();
    expect(post({ nutrition: "" }).nutrition).toBeUndefined();
    expect(post({ nutrition: "{oops" }).nutrition).toBeUndefined();
    expect(
      post({
        nutrition: JSON.stringify({ ...KATSUDON_LABEL, source: "model" }),
      }).nutrition,
    ).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ */
/* The backfill report's pure parts                                    */
/* ------------------------------------------------------------------ */

function recipe(fields: Partial<Recipe> = {}): Recipe {
  return { name: "R", date: 1, ...fields };
}

describe("nutrition-from-sources: candidates and the sample", () => {
  it("asks food recipes with a source page and no label; counts the rest by why", () => {
    const { candidates, skipped } = candidatesOf([
      {
        slug: "a",
        recipe: recipe({ source: { url: "https://a.example/x#c" } }),
      },
      { slug: "b", recipe: recipe() },
      {
        slug: "c",
        recipe: recipe({
          source: { url: "https://bar.example/y" },
          tags: ["drink"],
        }),
      },
      {
        slug: "d",
        recipe: recipe({
          source: { url: "https://www.youtube.com/watch?v=1" },
        }),
      },
      { slug: "e", recipe: recipe({ source: { url: "cookbook, p. 12" } }) },
      {
        slug: "f",
        recipe: recipe({
          source: { url: "https://f.example/z" },
          nutrition: KATSUDON_LABEL,
        }),
      },
    ]);
    expect(
      candidates.map((candidate) => [candidate.slug, candidate.url]),
    ).toEqual([["a", "https://a.example/x"]]);
    expect(skipped).toEqual({
      drink: 1,
      "no-source": 1,
      "not-a-page": 1,
      video: 1,
      "has-label": 1,
    });
  });

  const pool: Candidate[] = [
    ...["s1", "s2", "s3", "s4"].map((slug) => ({
      slug,
      url: `https://sallysbakingaddiction.com/${slug}`,
      host: "sallysbakingaddiction.com",
      recipe: recipe(),
    })),
    ...["k1", "k2"].map((slug) => ({
      slug,
      url: `https://www.kingarthurbaking.com/${slug}`,
      host: "kingarthurbaking.com",
      recipe: recipe(),
    })),
    {
      slug: "o1",
      url: "https://one.example/o1",
      host: "one.example",
      recipe: recipe(),
    },
  ];

  it("draws the same pages for the same seed, at most the limit", () => {
    const first = sampleCandidates(pool, 5, 7).map((c) => c.slug);
    expect(first).toHaveLength(5);
    expect(sampleCandidates(pool, 5, 7).map((c) => c.slug)).toEqual(first);
    /* The input's order doesn't matter: it is sorted by slug first. */
    expect(
      sampleCandidates([...pool].reverse(), 5, 7).map((c) => c.slug),
    ).toEqual(first);
    expect(sampleCandidates(pool, 100, 7)).toHaveLength(pool.length);
    expect(sampleCandidates(pool, 0, 7)).toEqual([]);
  });

  it("asks one site at a time in turn, the busiest first", () => {
    const hosts = sampleCandidates(pool, pool.length, 3).map((c) => c.host);
    expect(hosts.slice(0, 3)).toEqual([
      "sallysbakingaddiction.com",
      "kingarthurbaking.com",
      "one.example",
    ]);
    expect(hosts.slice(3, 5)).toEqual([
      "sallysbakingaddiction.com",
      "kingarthurbaking.com",
    ]);
    expect(hosts.slice(5)).toEqual([
      "sallysbakingaddiction.com",
      "sallysbakingaddiction.com",
    ]);
  });
});

describe("nutrition-from-sources: a row and the summary", () => {
  const tables = { grams: gramsTableOf([]), nutrition: nutritionTableOf([]) };
  /* 200 g of sugar for 4 servings: 774 kcal / 4 ≈ 194 a serving. */
  const sugary: Candidate = {
    slug: "sugar",
    url: "https://a.example/sugar",
    host: "a.example",
    recipe: recipe({
      recipeYield: "4 servings",
      ingredients: [{ ingredient: "200 g granulated sugar" }],
    }),
  };

  it("compares calories a serving when both are there", () => {
    const row = compareRow(
      sugary,
      {
        status: "label",
        nutrition: {
          source: "page",
          perServing: { kcal: 150 },
          servingSize: "1/4 of the batch",
          readAt: READ_AT,
        },
      },
      tables,
    );
    expect(row).toMatchObject({
      slug: "sugar",
      status: "label",
      pageKcal: 150,
      servingSize: "1/4 of the batch",
      servingsEstimate: false,
      byWeight: 1,
      counted: 1,
    });
    expect(row.workedKcal).toBeGreaterThan(180);
    expect(row.workedKcal).toBeLessThan(210);
    expect(row.differs).toBe(true);
    expect(row.ratio).toBeCloseTo((row.workedKcal! - 150) / 150, 1);
  });

  it("says why a page gave nothing to compare", () => {
    expect(
      compareRow(sugary, { status: "failed", why: "HTTP 403" }, tables),
    ).toEqual({
      slug: "sugar",
      host: "a.example",
      url: "https://a.example/sugar",
      status: "failed",
      why: "HTTP 403",
    });
    expect(
      compareRow(sugary, { status: "no-label" }, tables),
    ).not.toHaveProperty("pageKcal");
  });

  it("quantiles between values, as a spread reads them", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10], 0.25)).toBe(10);
    expect(quantile([], 0.5)).toBeNaN();
  });

  it("summarizes the counts, every row's spread and the well-counted one's", () => {
    const base = { host: "a.example", url: "https://a.example/" };
    const rows: Row[] = [
      { ...base, slug: "1", status: "failed", why: "HTTP 403" },
      { ...base, slug: "2", status: "no-recipe" },
      { ...base, slug: "3", status: "no-label" },
      {
        ...base,
        slug: "4",
        status: "label",
        pageKcal: 200,
        workedKcal: 220,
        ratio: 0.1,
        differs: false,
        servingsEstimate: false,
        byWeight: 0.95,
      },
      {
        ...base,
        slug: "5",
        status: "label",
        pageKcal: 400,
        workedKcal: 200,
        ratio: -0.5,
        differs: true,
        servingsEstimate: true,
        byWeight: 1,
      },
      { ...base, slug: "6", status: "label", pageKcal: undefined },
    ];
    const summary = summarize(rows);
    expect(summary).toMatchObject({
      asked: 6,
      failed: 1,
      recipeNode: 4,
      label: 3,
      kcal: 2,
      hosts: { "a.example": 6 },
    });
    expect(summary.all).toEqual({
      n: 2,
      median: -0.2,
      p25: -0.35,
      p75: -0.05,
      medianAbs: 0.3,
      kcal: { median: -90, p25: -145, p75: -35 },
      differ: 1,
    });
    expect(summary.wellCounted).toMatchObject({ n: 1, median: 0.1, differ: 0 });
    expect(spreadOf([])).toBeUndefined();
  });
});
