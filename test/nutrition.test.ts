// Epic 58, 58a: a line's grams (`lineGrams`: stored, volume, weight, a
// count), a recipe's label per serving (`recipeNutrition`: alternatives,
// as-needed, linked and not-in-bank lines, added sugars, coverage, label
// rounding), servings (`servingsOf`, `yieldReading` with markup) and the
// bank's lookups. Pure: the built-in seeds only, no model.

import { describe, expect, it } from "vitest";

import { createIngredient } from "recipe-website-common/util/parseIngredients";
import { gramsTableOf } from "recipe-website-common/util/gramsBank";
import {
  builtInNutritionOf,
  energyAgrees,
  nutritionOf,
  nutritionTableOf,
  type Per100g,
} from "recipe-website-common/util/nutritionBank";
import { lineGrams, storedGramsOf } from "recipe-website-common/util/lineGrams";
import {
  isSweetenerKey,
  recipeNutrition,
  roundLabel,
} from "recipe-website-common/util/nutrition";
import {
  PAGE_SERVING_KCAL_MIN,
  servingsOf,
  yieldReading as commonYieldReading,
} from "recipe-website-common/util/servings";
import { yieldReading } from "../websites/recipe-website/editor/controller/agent/intents/text";

const grams = gramsTableOf();
const nutrition = nutritionTableOf();
const stored = (text: string) => createIngredient(text)!.ingredient;
const weigh = (text: string) =>
  lineGrams(text.includes("<") ? text : stored(text), grams, nutrition);

describe("lineGrams (D1)", () => {
  it("takes the line's own grams first, in the house form or plain", () => {
    expect(
      weigh('2 cups (<Multiplyable baseNumber="400" />g) brown sugar'),
    ).toEqual({ grams: 400, how: "stored", why: "the line's own 400 g" });
    expect(weigh("200 g bread flour")).toMatchObject({
      grams: 200,
      how: "stored",
    });
    expect(storedGramsOf("1.2 kg flour")).toBe(1200);
    expect(storedGramsOf("2 cups flour")).toBeUndefined();
  });

  it("weighs a volume through the grams bank, else USDA's cup", () => {
    expect(weigh("1 cup all-purpose flour")).toEqual({
      grams: 120,
      how: "volume",
      why: "120 g a cup × 1 cup (built in)",
    });
    /* The grams chart has no broth; USDA's cup of it is 249 g. */
    expect(weigh("1/2 cup chicken broth")).toEqual({
      grams: 124.5,
      how: "volume",
      why: "249 g a cup × ½ cup (USDA)",
    });
  });

  it("converts ounces, pounds and a container's written size", () => {
    expect(weigh("1 lb ground beef")).toMatchObject({
      grams: 453.6,
      how: "weight",
    });
    expect(weigh("8 oz cream cheese")).toMatchObject({
      grams: 226.8,
      how: "weight",
    });
    expect(weigh("1 (15-ounce) can black beans, drained")).toMatchObject({
      grams: 425.25,
      how: "weight",
      why: "1 can of 425 g",
    });
  });

  it("counts pieces by a size it names, the usual size, or medium", () => {
    /* Eggs are large unless the line says otherwise (Da7). */
    expect(weigh("2 eggs")).toEqual({
      grams: 100,
      how: "each",
      why: "2 × large, 50 g each",
    });
    expect(weigh("3 medium eggs")).toMatchObject({ grams: 132 });
    expect(weigh("1 onion")).toMatchObject({
      grams: 110,
      why: "1 × medium, 110 g each",
    });
    expect(weigh("1 large onion")).toMatchObject({ grams: 150 });
    /* A word the food has a weight for: one lemon's juice, a breast. */
    expect(weigh("juice of 1 lemon")).toMatchObject({ grams: 48 });
    expect(weigh("2 chicken breasts")).toMatchObject({ grams: 348 });
  });

  it("counts a container by its unit", () => {
    expect(weigh("3 cloves garlic, minced")).toEqual({
      grams: 9,
      how: "each",
      why: "3 cloves, 3 g each",
    });
    expect(weigh("2 sticks unsalted butter")).toMatchObject({ grams: 226 });
    expect(weigh("3 slices bacon")).toMatchObject({ grams: 84 });
  });

  it("lets only the name pick a piece weight, not the prep note (Da13)", () => {
    /* A lime is 67 g whole; "wedges" after the comma used to give 8 g each. */
    expect(weigh("2 limes, cut into wedges")).toMatchObject({ grams: 134 });
    expect(weigh("1 lemon, cut into wedges")).toMatchObject({ grams: 58 });
    expect(weigh("1 onion, cut into rings")).toMatchObject({ grams: 110 });
    expect(weigh("1 lemon, cut into slices")).toMatchObject({ grams: 58 });
    expect(weigh("1 tomato, sliced into slices")).toMatchObject({ grams: 123 });
    /* A part as the line's own unit or head noun still weighs as that part. */
    expect(weigh("1 lime wedge")).toMatchObject({ grams: 8 });
    expect(weigh("3 slices bacon")).toMatchObject({ grams: 84 });
  });

  it("reads grams between the count and a container as one container's (Da12)", () => {
    expect(weigh("2 (400 g) cans chickpeas")).toMatchObject({
      grams: 800,
      how: "weight",
    });
    expect(weigh("2 x 400g tins chickpeas")).toMatchObject({ grams: 800 });
    expect(weigh("3 (100 g) bars dark chocolate")).toMatchObject({
      grams: 300,
    });
    expect(weigh("2 (15-ounce) cans black beans")).toMatchObject({
      grams: 850.5,
    });
    expect(storedGramsOf("2 (400 g) cans chickpeas")).toBeUndefined();
    /* The house form after the unit, and a count's, are the line's total. */
    expect(
      weigh('2 cups (<Multiplyable baseNumber="400" />g) sugar'),
    ).toMatchObject({ grams: 400, how: "stored" });
    expect(weigh('2 eggs (<Multiplyable baseNumber="100" />g)')).toMatchObject({
      grams: 100,
      how: "stored",
    });
    expect(weigh("1 lb (454 g) beef")).toMatchObject({ grams: 454 });
    /* A millilitre size counts at a gram each (density 1). */
    expect(weigh("1 (750 ml) bottle wine")).toMatchObject({
      grams: 750,
      how: "weight",
    });
  });

  it("lets a bracketed weight beat the volume's density (Da14)", () => {
    expect(weigh("1 cup (6 oz) shredded cheddar")).toMatchObject({
      grams: expect.closeTo(170.1, 1),
      how: "weight",
    });
    expect(weigh("1 cup (8 oz) cream cheese")).toMatchObject({
      grams: expect.closeTo(226.8, 1),
    });
    /* No bracket: the density, as before. */
    expect(weigh("1 cup all-purpose flour")).toMatchObject({ how: "volume" });
  });

  it("takes a range at its low end, as a yield does (Da11)", () => {
    expect(weigh("2-3 eggs")).toMatchObject({ grams: 100 });
    expect(weigh("2 to 3 eggs")).toMatchObject({ grams: 100 });
    expect(weigh("1-2 cups all-purpose flour")).toMatchObject({ grams: 120 });
    expect(weigh("1/2-1 cup all-purpose flour")).toMatchObject({ grams: 60 });
    expect(weigh("2 eggs")).toMatchObject({ grams: 100 });
  });

  it("says why it can't weigh a line", () => {
    expect(weigh("salt to taste")).toEqual({ status: "as-needed" });
    expect(weigh("a pinch of salt")).toEqual({ status: "as-needed" });
    expect(weigh("2 tbsp gochujang")).toEqual({ status: "no-weight" });
    expect(weigh("2 sprigs thyme")).toEqual({ status: "no-weight" });
    expect(
      lineGrams("For the sauce", grams, nutrition, { heading: true }),
    ).toEqual({ status: "heading" });
  });
});

describe("the bank's lookups", () => {
  it("finds a line by its key, and loosely without colour or size words", () => {
    expect(nutritionOf(nutrition, stored("1 cup chopped onion"))).toMatchObject(
      {
        key: "chopped onion",
        loose: false,
        origin: "built-in",
        from: "usda:170000",
      },
    );
    expect(
      nutritionOf(nutrition, stored("1 diced yellow onion")),
    ).toMatchObject({
      key: "chopped onion",
      loose: false,
    });
    expect(nutritionOf(nutrition, stored("1 sweet onion"))).toMatchObject({
      key: "onion",
      loose: true,
    });
    expect(nutritionOf(nutrition, stored("2 baby potatoes"))).toMatchObject({
      key: "potato",
      loose: true,
    });
    expect(nutritionOf(nutrition, stored("2 tbsp gochujang"))).toBeUndefined();
  });

  it("lays a person's entries over the seed", () => {
    const per100g: Per100g = {
      ...builtInNutritionOf("tahini")!.per100g,
      kcal: 600,
    };
    const table = nutritionTableOf([
      { key: "tahini", name: "tahini", per100g, from: "you" },
      {
        key: "gochujang",
        name: "gochujang",
        per100g: { ...per100g, kcal: 195 },
        from: "model",
      },
    ]);
    expect(table.get("tahini")).toMatchObject({
      origin: "changed",
      from: "you",
      builtIn: expect.objectContaining({ kcal: 595 }),
    });
    expect(table.get("gochujang")).toMatchObject({
      origin: "yours",
      from: "model",
    });
    /* An entry without per-piece weights keeps the seed's. */
    const eggs = nutritionTableOf([
      {
        key: "egg",
        name: "egg",
        per100g: builtInNutritionOf("egg")!.per100g,
        from: "you",
      },
    ]);
    expect(eggs.get("egg")).toMatchObject({
      each: expect.objectContaining({ large: 50 }),
      usual: "large",
    });
  });
});

/** Roger's recipe shapes: alternatives (45e), a linked crust, as needed. */
const FIXTURE = {
  recipeYield: '<Multiplyable baseNumber="6" /> servings',
  tags: ["main"],
  instructions: [
    { text: "Mix." },
    { name: "Bagels", choice: "Then make", instructions: [{ text: "Boil." }] },
    { name: "Rolls", choice: "Then make", instructions: [{ text: "Bake." }] },
  ],
  ingredients: [
    { ingredient: stored("2 cups all-purpose flour") },
    { ingredient: stored("1 cup granulated sugar") },
    { ingredient: stored("2 eggs") },
    { ingredient: stored("salt to taste") },
    { ingredient: stored("1 lb ground beef") },
    { ingredient: "1 batch [pie crust](/recipe/pie-crust)" },
    { ingredient: stored("50 g gochujang") },
    { ingredient: stored("2 bay leaves, or more") },
    {
      ingredient: "For the bagels",
      type: "heading" as const,
      choice: "Then make",
    },
    { ingredient: stored("1 tbsp honey") },
    {
      ingredient: "For the rolls",
      type: "heading" as const,
      choice: "Then make",
    },
    { ingredient: stored("2 tbsp butter") },
  ],
};

describe("recipeNutrition", () => {
  const label = recipeNutrition(FIXTURE, { grams, nutrition });

  it("reads each line: counted, as needed, linked, not in the bank, other options", () => {
    expect(
      label.lines.map((line) => [line.index, line.status, line.grams]),
    ).toEqual([
      [0, "counted", 240],
      [1, "counted", 200],
      [2, "counted", 100],
      [3, "as-needed", undefined],
      [4, "counted", 454],
      [5, "linked", undefined],
      [6, "not-in-bank", 50],
      [7, "counted", 0.5],
      [8, "heading", undefined],
      [9, "counted", 21],
      [10, "heading", undefined],
      [11, "choice-skipped", undefined],
    ]);
    expect(label.lines[5]).toMatchObject({
      linked: "pie-crust",
      text: "1 batch pie crust",
    });
    expect(label.lines[2]).toMatchObject({ key: "egg", how: "each" });
    expect(label.lines[3]).toMatchObject({ key: "salt" });
  });

  it("says its coverage: lines, and the counted share of the known grams", () => {
    expect(label.coverage.counted).toBe(6);
    expect(label.coverage.of).toBe(9);
    const counted = 240 + 200 + 100 + 453.6 + 0.4 + 21;
    expect(label.coverage.byWeight).toBeCloseTo(counted / (counted + 50), 6);
  });

  it("sums the counted lines and divides by the yield's servings", () => {
    const per = (key: string) => builtInNutritionOf(key)!.per100g;
    const kcal =
      2.4 * per("all purpose flour").kcal +
      2 * per("granulated sugar").kcal +
      1 * per("egg").kcal +
      4.536 * per("ground beef").kcal +
      0.004 * per("bay leaf").kcal +
      0.21 * per("honey").kcal;
    expect(label.exact.total.kcal).toBeCloseTo(kcal, 6);
    expect(label.servings).toEqual({
      count: 6,
      how: "6 servings",
      estimate: false,
    });
    expect(label.exact.perServing.kcal).toBeCloseTo(kcal / 6, 6);
    expect(label.perServing.kcal).toBe(roundLabel("kcal", kcal / 6));
    expect(label.total.kcal).toBe(3010);
  });

  it("counts a sweetener's sugars as added (D2)", () => {
    expect(label.addedSugars.keys).toEqual(["granulated sugar", "honey"]);
    const added =
      2 * builtInNutritionOf("granulated sugar")!.per100g.sugars +
      0.21 * builtInNutritionOf("honey")!.per100g.sugars;
    expect(label.exact.total.addedSugars).toBeCloseTo(added, 6);
    expect(label.exact.total.sugars).toBeGreaterThan(added);
    expect(isSweetenerKey("light brown sugar")).toBe(true);
    expect(isSweetenerKey("maple syrup")).toBe(true);
    expect(isSweetenerKey("molasses")).toBe(true);
    expect(isSweetenerKey("sugar snap pea")).toBe(false);
    expect(isSweetenerKey("all purpose flour")).toBe(false);
  });

  it("estimates servings from calories when there is no yield (D4)", () => {
    const noYield = { ...FIXTURE, recipeYield: undefined };
    const estimated = recipeNutrition(noYield, { grams, nutrition });
    expect(estimated.servings).toEqual({
      count: 5,
      how: "≈ 5 servings, worked out from 3,008 kcal at ~550 a main",
      estimate: true,
    });
  });

  it("reads a recipe with no ingredients as nothing counted", () => {
    const empty = recipeNutrition({ tags: ["dessert"] }, { grams, nutrition });
    expect(empty.lines).toEqual([]);
    expect(empty.coverage).toEqual({ counted: 0, of: 0, byWeight: 0 });
    expect(empty.servings.estimate).toBe(true);
    expect(empty.perServing.kcal).toBe(0);
  });
});

describe("the energy check (Da9)", () => {
  const macros = (protein: number): Per100g =>
    ({ protein, carbs: 0, fat: 0, fiber: 0 }) as Per100g;

  it("compares the macros' energy with the stated kcal, within 20% of it", () => {
    expect(energyAgrees({ ...macros(25), kcal: 100 })).toBe(true);
    expect(energyAgrees({ ...macros(29), kcal: 100 })).toBe(true);
    /* Macros 25% over the stated 100 used to pass, against the larger. */
    expect(energyAgrees({ ...macros(31.25), kcal: 100 })).toBe(false);
    expect(energyAgrees({ ...macros(20), kcal: 100 })).toBe(true);
    expect(energyAgrees({ ...macros(19), kcal: 100 })).toBe(false);
    /* Near-zero foods: within 10 kcal either way. */
    expect(energyAgrees({ ...macros(2), kcal: 0 })).toBe(true);
    expect(energyAgrees({ ...macros(5), kcal: 0 })).toBe(false);
  });
});

describe("label rounding", () => {
  it("rounds calories to 5 under 50 and 10 above, grams to halves under 5", () => {
    expect(roundLabel("kcal", 4)).toBe(0);
    expect(roundLabel("kcal", 47)).toBe(45);
    expect(roundLabel("kcal", 52)).toBe(50);
    expect(roundLabel("kcal", 486)).toBe(490);
    expect(roundLabel("fat", 0.4)).toBe(0);
    expect(roundLabel("fat", 3.3)).toBe(3.5);
    expect(roundLabel("protein", 12.6)).toBe(13);
    expect(roundLabel("addedSugars", 4.2)).toBe(4);
    expect(roundLabel("sodium", 12.6)).toBe(13);
    expect(roundLabel("iron", 3.4)).toBe(3);
  });
});

describe("servings (D4)", () => {
  it("reads a yield with its markup (the yieldReading fix)", () => {
    const yieldText = '<Multiplyable baseNumber="6" /> servings';
    expect(yieldReading(yieldText)).toEqual({ count: 6, estimate: false });
    expect(commonYieldReading(yieldText)).toEqual({
      count: 6,
      estimate: false,
    });
    expect(
      yieldReading('Makes <Multiplyable baseNumber="24" /> cookies'),
    ).toEqual({
      count: 24,
      how: "Makes 24 cookies, 1 a serving",
      estimate: false,
    });
    expect(servingsOf({ recipeYield: yieldText })).toEqual({
      count: 6,
      how: "6 servings",
      estimate: false,
    });
  });

  it("reads Serves N, dozens and whole items", () => {
    expect(servingsOf({ recipeYield: "Serves 4" })).toMatchObject({
      count: 4,
      estimate: false,
    });
    expect(servingsOf({ recipeYield: "2 dozen cookies" })).toEqual({
      count: 24,
      how: "2 dozen cookies, 1 a serving",
      estimate: false,
    });
    expect(servingsOf({ recipeYield: "One 9-inch pie" })).toMatchObject({
      count: 8,
      estimate: true,
    });
  });

  it("counts by the source page's own serving when there is no yield", () => {
    const main = { tags: ["main"] };
    const page = { perServing: { kcal: 210 } };
    expect(servingsOf(main, 640, page)).toEqual({
      count: 3,
      how: "≈ 3 servings, worked out from 640 kcal at the source page's 210 a serving",
      estimate: true,
      fromPage: true,
    });
    /* A yield of its own wins, a whole pan too. */
    expect(servingsOf({ recipeYield: "Serves 4" }, 640, page).count).toBe(4);
    expect(
      servingsOf({ recipeYield: "1 9x13-inch pan" }, 640, page).fromPage,
    ).toBeUndefined();
    /* Pieces, grams, a page serving that is a piece, a label with no
     * calories, and a recipe far short of one page serving: a main's guess. */
    for (const other of [
      { ...page, servingSize: "2 rolls" },
      { ...page, servingSize: "100 g" },
      { perServing: { kcal: PAGE_SERVING_KCAL_MIN - 1 } },
      { perServing: {} },
      { perServing: { kcal: 1500 } },
      {},
      undefined,
    ]) {
      expect(servingsOf(main, 640, other)).toEqual(servingsOf(main, 640));
    }
  });

  it("asks the page only when enough of the recipe is counted", () => {
    const page = {
      source: "page" as const,
      perServing: { kcal: 200 },
      readAt: 1,
    };
    const flour = { ingredient: stored("240 g all-purpose flour") };
    const labelOf = (unknown: string) =>
      recipeNutrition(
        {
          tags: ["main"],
          ingredients: [flour, { ingredient: stored(unknown) }],
          nutrition: page,
        } as never,
        { grams, nutrition },
      );
    const counted = labelOf("20 g dragonfruit");
    expect(counted.servings.fromPage).toBe(true);
    expect(counted.servings.count).toBe(
      Math.round(counted.exact.total.kcal / 200),
    );
    expect(counted.perServing.kcal).toBe(
      roundLabel("kcal", counted.exact.total.kcal / counted.servings.count),
    );
    expect(labelOf("900 g dragonfruit").servings.fromPage).toBeUndefined();
  });

  it("works one out from calories and the course, marked", () => {
    expect(servingsOf({ tags: ["main"] }, 3300)).toEqual({
      count: 6,
      how: "≈ 6 servings, worked out from 3,300 kcal at ~550 a main",
      estimate: true,
    });
    expect(servingsOf({ tags: ["dessert", "main"] }, 1500)).toMatchObject({
      count: 5,
      estimate: true,
    });
    expect(servingsOf({ tags: ["side"] }, 90)).toMatchObject({ count: 1 });
    expect(servingsOf({ tags: [] })).toEqual({
      count: 1,
      how: "≈ 1 serving: no yield, and no calories to work one out from",
      estimate: true,
    });
  });

  it("has bread, sauce and pizza in the course table (Da8)", () => {
    expect(servingsOf({ tags: ["bread"] }, 2400)).toMatchObject({
      count: 12,
      how: "≈ 12 servings, worked out from 2,400 kcal at ~200 a slice",
    });
    expect(servingsOf({ tags: ["sauce"] }, 800)).toMatchObject({ count: 10 });
    expect(servingsOf({ tags: ["pizza", "main"] }, 2400)).toMatchObject({
      count: 4,
    });
    /* Dessert still comes first: banana bread is a dessert. */
    expect(servingsOf({ tags: ["bread", "dessert"] }, 2400)).toMatchObject({
      count: 8,
    });
  });

  it("counts a drink by its drinks", () => {
    expect(servingsOf({ tags: ["drink"] })).toEqual({
      count: 1,
      how: "1 drink",
      estimate: false,
    });
    expect(
      servingsOf({ tags: ["drink"], recipeYield: "2 cocktails" }),
    ).toMatchObject({
      count: 2,
      how: "2 drinks",
    });
    /* A pitcher: no drinks counted, so worked out at ~150 a drink. */
    expect(
      servingsOf({ tags: ["drink"], recipeYield: "1 pitcher" }, 1200),
    ).toEqual({
      count: 8,
      how: "≈ 8 servings, worked out from 1,200 kcal at ~150 a drink",
      estimate: true,
    });
  });
});
