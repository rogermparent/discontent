// @vitest-environment node
//
// Epic 58, 58b: the Nutrition panel's data, shaped on the server from 58a's
// `recipeNutrition` (`nutritionPanelOf` / `panelOf`): the label in label
// order with what sits under what, per serving rounded and the whole recipe
// unrounded (the page scales it), the coverage line and what wasn't counted
// (D3), the servings (D4), and each line's story — loose matches and house
// piece weights marked. Then the edit page's and the CLI's helpers: what the
// model could be asked (`missingNutritionOf`), a model's values laid over
// the bank as ≈ (`withModelValues`), and the entry a kept value saves
// (`modelEntryOf`). Pure; no model, no content directory.

import { describe, expect, it } from "vitest";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  builtInNutritionOf,
  nutritionTableOf,
} from "recipe-website-common/util/nutritionBank";
import { recipeNutrition } from "recipe-website-common/util/nutrition";
import {
  coverageText,
  eachWordOf,
  missingNutritionOf,
  modelEntryOf,
  nutritionPanelOf,
  pagePanelOf,
  panelOf,
  withModelValues,
} from "recipe-website-common/util/nutritionPanel";
import type { PageNutrient } from "recipe-website-common/util/pageNutrition";
import {
  countOf,
  roundByUnit,
} from "recipe-website-common/util/nutritionLabel";

const stored = (text: string) => createIngredient(text)!.ingredient;
const tables = { grams: gramsTableOf(), nutrition: nutritionTableOf() };

const RECIPE = {
  recipeYield: "4 servings",
  tags: ["main"],
  ingredients: [
    { ingredient: stored("2 cups all-purpose flour") },
    { ingredient: stored("1 cup granulated sugar") },
    { ingredient: stored("2 eggs") },
    { ingredient: stored("salt to taste") },
    { ingredient: stored("2 bay leaves") },
    { ingredient: stored("2 tbsp gochujang") },
    { ingredient: stored("50 g gochujang") },
    { ingredient: stored("2 dragonfruit") },
    { ingredient: stored("1 sweet onion") },
    { ingredient: "1 batch [pie crust](/recipe/pie-crust)" },
    { ingredient: "For the top", type: "heading" as const },
    { ingredient: stored("1 tbsp butter") },
  ],
};

/** A plausible gochujang: 195 kcal against the macros' 200. */
const GOCHUJANG = {
  kcal: 195,
  fat: 1.6,
  satFat: 0.3,
  cholesterol: 0,
  sodium: 2400,
  carbs: 43,
  fiber: 2,
  sugars: 21,
  protein: 4.4,
  potassium: 300,
  calcium: 30,
  iron: 2,
};

describe("the panel's data (58b)", () => {
  const panel = nutritionPanelOf(RECIPE, tables)!;

  it("lists the full label in label order, with what sits under what (D2)", () => {
    expect(panel.rows.map((row) => row.key)).toEqual([
      "kcal",
      "fat",
      "satFat",
      "cholesterol",
      "sodium",
      "carbs",
      "fiber",
      "sugars",
      "addedSugars",
      "protein",
      "potassium",
      "calcium",
      "iron",
    ]);
    expect(
      panel.rows.filter((row) => row.indent).map((row) => row.key),
    ).toEqual(["satFat", "fiber", "sugars", "addedSugars"]);
    expect(panel.rows[0]).toMatchObject({
      label: "Calories",
      unit: "kcal",
    });
    expect(panel.rows.find((row) => row.key === "addedSugars")).toMatchObject({
      label: "Added sugars",
      unit: "g",
    });
    expect(panel.rows.find((row) => row.key === "sodium")?.unit).toBe("mg");
  });

  it("rounds a serving as a label does, and keeps the whole recipe exact for the scaler", () => {
    const result = recipeNutrition(RECIPE, tables);
    const kcal = panel.rows[0];
    expect(kcal.total).toBeCloseTo(result.exact.total.kcal, 6);
    expect(kcal.perServing).toBe(result.perServing.kcal);
    expect(kcal.perServing).toBe(roundByUnit("kcal", kcal.total / 4));
    expect(panel.servings).toEqual({
      count: 4,
      how: "4 servings",
      estimate: false,
    });
    expect(panel.noun).toBe("serving");
    expect(panel.modelEstimate).toBe(false);
    expect(panel.firstOptions).toBe(false);
  });

  it("says what it counted and names what it didn't (D3)", () => {
    expect(panel.coverage).toMatchObject({
      counted: 6,
      of: 11,
      percent: 93,
      text: "From 6 of 11 lines (93% by weight).",
    });
    expect(panel.coverage.notCounted).toEqual([
      { text: "salt to taste" },
      { text: "2 tbsp gochujang", why: "not in the bank" },
      { text: "50 g gochujang", why: "not in the bank" },
      { text: "2 dragonfruit", why: "not in the bank" },
      { text: "1 batch pie crust", why: "a linked recipe" },
    ]);
    expect(panel.addedFrom).toEqual(["granulated sugar"]);
  });

  it("tells each line's story: grams, how, the key, loose and house weights", () => {
    const line = (n: number) => panel.lines.find((each) => each.line === n);
    expect(panel.lines.map((each) => each.line)).not.toContain(11);
    expect(line(1)).toMatchObject({
      status: "counted",
      grams: 240,
      how: "volume",
      key: "all purpose flour",
      source: "USDA (built in)",
    });
    expect(line(2)).toMatchObject({ added: true });
    expect(line(3)).toMatchObject({ how: "each", why: "2 × large, 50 g each" });
    expect(line(3)?.house).toBeUndefined();
    expect(line(5)).toMatchObject({ key: "bay leaf", house: true });
    expect(line(9)).toMatchObject({ key: "onion", loose: true });
    expect(line(7)).toMatchObject({
      status: "not-in-bank",
      grams: 50,
      statusText: "not in the bank: not counted",
    });
    expect(line(10)).toMatchObject({
      status: "linked",
      statusText: "a linked recipe: not counted",
    });
    expect(line(4)?.statusText).toBe("as needed: not counted");
  });

  it("is per drink on a drink, and absent when no line counts", () => {
    const drink = nutritionPanelOf(
      {
        tags: ["drink"],
        recipeYield: "2 drinks",
        ingredients: [{ ingredient: stored("4 oz gin") }],
      },
      tables,
    );
    expect(drink?.noun).toBe("drink");
    expect(drink?.servings.count).toBe(2);
    expect(countOf(2, "drink")).toBe("2 drinks");
    expect(
      nutritionPanelOf(
        { ingredients: [{ ingredient: stored("salt to taste") }] },
        tables,
      ),
    ).toBeUndefined();
    expect(nutritionPanelOf({ ingredients: [] }, tables)).toBeUndefined();
  });

  it("marks servings worked out from the calories (D4)", () => {
    const estimated = nutritionPanelOf(
      { ...RECIPE, recipeYield: undefined },
      tables,
    )!;
    expect(estimated.servings.estimate).toBe(true);
    expect(estimated.servings.how).toMatch(
      /^≈ \d+ servings, worked out from [\d,]+ kcal at ~550 a main$/,
    );
  });

  it("words the coverage line", () => {
    expect(coverageText(3, 3, 100)).toBe("From all 3 lines.");
    expect(coverageText(1, 1, 100)).toBe("From its one line.");
    expect(coverageText(14, 16, 97)).toBe(
      "From 14 of 16 lines (97% by weight).",
    );
    expect(coverageText(5, 6, 100)).toBe("From 5 of 6 lines.");
    expect(coverageText(0, 0, 0)).toBe("No ingredient lines to count.");
  });
});

describe("what the model could be asked (the edit page's step 1)", () => {
  const missing = missingNutritionOf(RECIPE, recipeNutrition(RECIPE, tables));

  it("asks once a key: nutrients for what the bank lacks, and a piece's weight with them for a count", () => {
    expect(missing.asks).toEqual([
      {
        key: "gochujang",
        text: "2 tbsp gochujang",
        lines: [6, 7],
        need: "nutrients",
        why: "not in the bank",
      },
      {
        key: "dragonfruit",
        text: "2 dragonfruit",
        lines: [8],
        need: "both",
        word: "medium",
        why: "not in the bank, and no weight for one",
      },
    ]);
    expect(missing.left).toEqual([
      {
        line: 6,
        text: "2 tbsp gochujang",
        why: "no grams a cup for it: Add grams can weigh it",
      },
    ]);
  });

  it("asks a piece's weight alone for a key the bank has", () => {
    const table = nutritionTableOf([
      {
        key: "dragonfruit",
        name: "dragonfruit",
        per100g: GOCHUJANG,
        from: "you",
      },
    ]);
    const recipe = { ingredients: [{ ingredient: stored("2 dragonfruit") }] };
    expect(
      missingNutritionOf(
        recipe,
        recipeNutrition(recipe, { grams: gramsTableOf(), nutrition: table }),
      ).asks,
    ).toEqual([
      {
        key: "dragonfruit",
        text: "2 dragonfruit",
        lines: [1],
        need: "each",
        word: "medium",
        why: "no weight for one medium",
      },
    ]);
  });

  it("weighs a piece by the container or the size the line names", () => {
    expect(eachWordOf(stored("1 bunch kale"))).toBe("bunch");
    expect(eachWordOf(stored("2 large dragonfruit"))).toBe("large");
    expect(eachWordOf(stored("2 dragonfruit"))).toBe("medium");
  });
});

describe("a model's values over the bank (≈, never saved here)", () => {
  it("lays them in, marked as the model's, and counts the lines they reach", () => {
    const laid = withModelValues(
      [],
      [
        { key: "gochujang", per100g: GOCHUJANG },
        /* A piece's weight with no nutrients under it lays nothing. */
        { key: "dragonfruit", each: { medium: 350 } },
      ],
    );
    expect([...laid.pending]).toEqual(["gochujang"]);
    const panel = panelOf(
      RECIPE,
      recipeNutrition(RECIPE, { ...tables, ...laid }),
    );
    expect(panel.modelEstimate).toBe(true);
    expect(panel.coverage.counted).toBe(7);
    expect(panel.lines.find((line) => line.line === 7)).toMatchObject({
      status: "counted",
      estimate: true,
      source: "the model's, not in the bank yet",
    });
  });

  it("saves a piece's weight with the bank's nutrients and its other pieces", () => {
    const entry = modelEntryOf(nutritionTableOf(), {
      key: "egg",
      each: { jumbo: 70 },
    });
    expect(entry).toMatchObject({
      key: "egg",
      per100g: builtInNutritionOf("egg")!.per100g,
      from: builtInNutritionOf("egg")!.fdcId
        ? `usda:${builtInNutritionOf("egg")!.fdcId}`
        : "usda:mix",
    });
    expect(entry?.each).toMatchObject({ large: 50, jumbo: 70 });
    expect(
      modelEntryOf(nutritionTableOf(), {
        key: "gochujang",
        per100g: GOCHUJANG,
      }),
    ).toEqual({
      key: "gochujang",
      name: "gochujang",
      per100g: GOCHUJANG,
      from: "model",
    });
    expect(
      modelEntryOf(nutritionTableOf(), {
        key: "dragonfruit",
        each: { medium: 1 },
      }),
    ).toBeUndefined();
  });

  it("marks a kept entry in the bank as the model's, not as ≈", () => {
    const nutrition = nutritionTableOf([
      {
        key: "gochujang",
        name: "gochujang",
        per100g: GOCHUJANG,
        from: "model",
      },
    ]);
    const panel = panelOf(
      RECIPE,
      recipeNutrition(RECIPE, { grams: gramsTableOf(), nutrition }),
    );
    expect(panel.modelEstimate).toBe(false);
    expect(panel.lines.find((line) => line.line === 7)).toMatchObject({
      status: "counted",
      source: "the model's, kept",
    });
  });
});

describe("the source page's own label beside the worked-out one (58c)", () => {
  const CAKE = {
    recipeYield: "4 servings",
    tags: ["dessert"],
    ingredients: [
      { ingredient: stored("2 cups all-purpose flour") },
      { ingredient: stored("1 cup granulated sugar") },
      { ingredient: stored("2 eggs") },
    ],
  };
  const label = (
    perServing: Partial<Record<PageNutrient, number>>,
    servingSize?: string,
  ) => ({
    source: "page" as const,
    perServing,
    ...(servingSize ? { servingSize } : {}),
    readAt: 1,
  });
  const workedKcal = nutritionPanelOf(CAKE, tables)!.rows.find(
    (row) => row.key === "kcal",
  )!.perServing;

  it("is absent without a label, and carries the page's values and serving size with one", () => {
    expect(nutritionPanelOf(CAKE, tables)!.page).toBeUndefined();
    const panel = nutritionPanelOf(
      { ...CAKE, nutrition: label({ kcal: 430, fat: 8.5 }, "1 slice") },
      tables,
    )!;
    expect(panel.page).toMatchObject({
      servingSize: "1 slice",
      values: { kcal: 430, fat: 8.5 },
    });
    /* Only what the page stated: no zero for a nutrient it left out. */
    expect(panel.page!.values).not.toHaveProperty("protein");
    /* The worked-out rows are untouched by it. */
    expect(panel.rows.find((row) => row.key === "kcal")!.perServing).toBe(
      workedKcal,
    );
  });

  it("does not say they differ within 25%, and says how far apart, either way", () => {
    const near = nutritionPanelOf(
      { ...CAKE, nutrition: label({ kcal: Math.round(workedKcal * 1.1) }) },
      tables,
    )!.page!.compare!;
    expect(near.differs).toBe(false);
    expect(near.worked).toBe(workedKcal);

    const low = nutritionPanelOf(
      { ...CAKE, nutrition: label({ kcal: Math.round(workedKcal / 2) }) },
      tables,
    )!.page!.compare!;
    expect(low).toMatchObject({ differs: true, higher: true });
    expect(low.percent).toBeGreaterThan(90);

    const high = nutritionPanelOf(
      { ...CAKE, nutrition: label({ kcal: workedKcal * 2 }) },
      tables,
    )!.page!.compare!;
    expect(high).toMatchObject({ differs: true, higher: false, percent: 50 });
  });

  it("has nothing to compare when the page states no calories", () => {
    const panel = nutritionPanelOf(
      { ...CAKE, nutrition: label({ fat: 8 }) },
      tables,
    )!;
    expect(panel.page!.compare).toBeUndefined();
  });

  it("lends its serving to a recipe with no yield, on every pick alike", () => {
    const page = {
      source: "page" as const,
      perServing: { kcal: 400 },
      readAt: 1,
    };
    const heading = (text: string, choice?: string) => ({
      ingredient: text,
      type: "heading" as const,
      ...(choice ? { choice } : {}),
    });
    const recipe = {
      tags: ["main"],
      ingredients: [
        { ingredient: stored("240 g all-purpose flour") },
        heading("Plain", "Filling"),
        { ingredient: stored("10 g butter") },
        heading("Rich", "Filling"),
        { ingredient: stored("200 g butter") },
      ],
      instructions: ["Plain", "Rich"].map((name) => ({
        name,
        choice: "Filling",
        instructions: [{ text: "Fill." }],
      })),
      nutrition: page,
    };
    const panel = nutritionPanelOf(recipe, tables)!;
    expect(panel.servings.fromPage).toBe(true);
    expect(panel.servings.count).toBe(Math.round(panel.rows[0].total / 400));
    const paths = Object.values(panel.choices!.paths);
    expect(paths).toHaveLength(2);
    /* The richer filling is a richer serving, not more servings. */
    expect(new Set(paths.map((path) => path.servings.count)).size).toBe(1);
    const [plain, rich] = paths.map((path) => path.perServing.kcal);
    expect(rich).toBeGreaterThan(plain);
  });

  it("is dropped when it holds no value", () => {
    expect(
      nutritionPanelOf({ ...CAKE, nutrition: label({}) }, tables)!.page,
    ).toBeUndefined();
  });

  it('names the page\'s bounds ("<1 g"), counted as half of them (59b)', () => {
    const panel = nutritionPanelOf(
      {
        ...CAKE,
        nutrition: {
          ...label({ kcal: workedKcal, fat: 0.5, sugars: 12 }),
          /* A mark on a nutrient the label lacks is not carried. */
          lessThan: { fat: true, sodium: true },
        },
      },
      tables,
    )!;
    expect(panel.page).toMatchObject({
      values: { kcal: workedKcal, fat: 0.5, sugars: 12 },
      lessThan: ["fat"],
    });
    /* The bound's half is what is compared. */
    expect(panel.page!.compare).toMatchObject({ differs: false });
    const plain = nutritionPanelOf(
      { ...CAKE, nutrition: label({ kcal: 300 }) },
      tables,
    )!;
    expect(plain.page).not.toHaveProperty("lessThan");
  });
});

describe("a label from before 58c", () => {
  it("is no page label: it has no `perServing`", () => {
    const old = { calories: "410 kcal" } as unknown as Parameters<
      typeof pagePanelOf
    >[0];
    expect(pagePanelOf(old, [])).toBeUndefined();
  });
});
