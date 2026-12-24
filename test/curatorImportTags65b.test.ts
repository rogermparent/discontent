// @vitest-environment node
//
// 65b: Roger's answers on epic 63's confirm page, rows a03–a05.
//
// - a03: an online ask that names no course takes the course its page's own
//   `recipeCategory` names, when that maps cleanly to a course term, marked
//   as the page's;
// - a04: "quick" in the ask writes `quick` on a page whose own time is 30
//   minutes or less; a cuisine the ask names writes its term, except where
//   the word is part of a dish's or an ingredient's name;
// - a05: a meat or fish line that offers a vegetarian choice ("chicken or
//   vegetable broth", "bacon (optional)") or sits in a set of alternatives
//   with a meatless option keeps a dish vegetarian, and `recipes retag`
//   reads a stored recipe's code-read tags again as a diff, held for a
//   person: adds written with --apply, a doubt taken off only with
//   --remove.
//
// Pure readings and a fake backend — never a model, never real content.

import { describe, expect, it } from "vitest";

import {
  askTags,
  categoryCourses,
  importTagReading,
  importTags,
  leavesVegetarianChoice,
  pageTags,
  statedTags,
  vegetarianReading,
} from "../websites/recipe-website/editor/controller/agent/intents/askTags";
import {
  askTagsLine,
  pageCategories,
  tagSourceWords,
} from "../websites/recipe-website/editor/controller/agent/intents/online";
import {
  choiceFreeLines,
  retaggedTags,
  retagRecipe,
} from "../websites/recipe-website/editor/controller/agent/retag";
import { retag } from "../websites/recipe-website/editor/cli/commands/retag";
import type { CuratorBackend } from "../websites/recipe-website/editor/cli/backend/types";
import { recipeCategories } from "recipe-website-common/util/importRecipeData";

const minutes = (n: number) => ({ minutes: n, from: "total" as const });

/* ------------------------------------------------------------------ */
/* a04: cuisine and quick from the ask                                 */
/* ------------------------------------------------------------------ */

describe("a cuisine the ask names (65b, a04)", () => {
  it("reads the cuisine beside the course and ingredient", () => {
    for (const [ask, tags] of [
      ["3 Thai dinners", ["main", "thai"]],
      [
        "3 Thai shrimp dinners I don't already have",
        ["main", "seafood", "thai"],
      ],
      ["Mexican chicken dinners", ["main", "chicken", "mexican"]],
      ["tex-mex dinners", ["main", "mexican"]],
      ["2 Middle Eastern bean salads", ["salad", "beans", "middle-eastern"]],
      ["French onion soup", ["soup", "french"]],
      ["Korean-American dinners", ["main", "korean"]],
      ["West Indian dinners", ["main", "caribbean"]],
      ["New England chowders", ["soup", "new-england"]],
    ] as const) {
      expect(statedTags(ask), ask).toEqual(tags);
    }
  });

  it("is no cuisine where the word names a dish or an ingredient", () => {
    for (const [ask, tags] of [
      ["dinners with Thai basil", ["main"]],
      ["Thai basil chicken dinners", ["main", "chicken"]],
      ["French toast for brunch", ["breakfast"]],
      ["sides to serve with french fries", ["side"]],
      ["English muffin breakfast sandwiches", ["breakfast", "sandwich"]],
      ["Spanish rice sides", ["side"]],
      ["dinners with Italian sausage", ["main"]],
      ["Greek yogurt breakfasts", ["breakfast"]],
      ["French bean sides", ["side"]],
      ["dinners with Chinese five-spice", ["main"]],
      ["Latin American dinners", ["main"]],
      ["American cheese sandwiches", ["sandwich"]],
      ["German chocolate desserts", ["dessert"]],
    ] as const) {
      expect(statedTags(ask), ask).toEqual(tags);
    }
  });

  it("rules a cuisine out as it rules a course out, and a side's partner is no cuisine", () => {
    expect(statedTags("dinners that aren't Italian")).toEqual(["main"]);
    expect(statedTags("no Mexican or Thai, just quick dinners")).toEqual([
      "main",
      "quick",
    ]);
    expect(statedTags("sides for a Thai curry")).toEqual(["side"]);
  });

  it("reads idioms that rule nothing out, and a cuisine's own style (review of #39)", () => {
    for (const [ask, tags] of [
      ["no-fuss quick Thai dinners", ["main", "thai", "quick"]],
      ["no fuss quick Thai dinners", ["main", "thai", "quick"]],
      ["not too spicy Thai dinners", ["main", "thai"]],
      ["not overly sweet quick Thai dinners", ["main", "thai", "quick"]],
      ["Mexican-style dinners", ["main", "mexican"]],
    ] as const) {
      expect(statedTags(ask), ask).toEqual(tags);
    }
  });

  it("keeps the 63a reading of askTags: course and main ingredient only", () => {
    expect(askTags("3 quick Thai shrimp dinners")).toEqual(["main", "seafood"]);
  });

  it("gives a pick of several cuisines the one its name shows, or none", () => {
    const tags = statedTags("Thai or Vietnamese noodle dinners");
    expect(tags).toEqual(["main", "thai", "vietnamese"]);
    expect(pageTags(tags, { name: "Vietnamese Bun Cha" })).toEqual([
      "main",
      "vietnamese",
    ]);
    expect(pageTags(tags, { name: "Drunken Noodles" })).toEqual(["main"]);
    expect(pageTags(statedTags("Thai dinners"), { name: "Larb" })).toEqual([
      "main",
      "thai",
    ]);
  });

  it("gives a quota's cuisine to its own picks (62j)", () => {
    const ask = "3 dinners: 2 Thai and 1 Mexican";
    const groups = ["Thai", "Mexican"];
    expect(
      importTags(ask, { name: "Pad See Ew" }, { group: "Thai", groups }),
    ).toEqual(["main", "thai"]);
    expect(
      importTags(ask, { name: "Chicken Tinga" }, { group: "Mexican", groups }),
    ).toEqual(["main", "mexican"]);
  });
});

describe("quick from the ask, on the page's time (65b, a04)", () => {
  const ask = "3 quick shrimp dinners I don't already have";
  const page = { name: "Garlic Shrimp", lines: ["1 lb shrimp"] };

  it("writes quick when the page's own time is 30 minutes or less", () => {
    expect(statedTags(ask)).toEqual(["main", "seafood", "quick"]);
    expect(importTags(ask, { ...page, time: minutes(20) })).toEqual([
      "main",
      "seafood",
      "quick",
    ]);
    expect(importTags(ask, { ...page, time: minutes(30) })).toContain("quick");
    expect(
      importTags(ask, {
        ...page,
        time: { minutes: 25, from: "prep + cook" },
      }),
    ).toContain("quick");
  });

  it("never on a longer page, one with only half its time, or none", () => {
    for (const time of [
      minutes(31),
      { minutes: 20, from: "prep + cook" as const, atLeast: true as const },
      undefined,
    ]) {
      expect(
        importTags(ask, { ...page, ...(time ? { time } : {}) }),
        JSON.stringify(time),
      ).toEqual(["main", "seafood"]);
    }
  });

  it("says the time, and drops quick when the pick missed it or the ask rules it out", () => {
    const reading = importTagReading(ask, { ...page, time: minutes(20) });
    expect(reading.notes).toEqual(["quick: the page's 20 min"]);
    expect(
      importTags(ask, { ...page, time: minutes(20) }, { misses: ["quick"] }),
    ).toEqual(["main", "seafood"]);
    expect(statedTags("dinners, nothing quick")).toEqual(["main"]);
    /* A quick bread is a bread, a quick pickle a method. */
    expect(statedTags("quick breads")).toEqual([]);
    expect(statedTags("tacos with quick pickled onions")).toEqual([]);
  });

  it('71d: "fast" and a time of 30 minutes or less ask for quick too', () => {
    for (const ask of [
      "3 fast shrimp dinners",
      "shrimp dinners, fast",
      "15-minute shrimp dinners",
      "15 min shrimp dinners",
      "shrimp dinners in under 30 minutes",
      "shrimp dinners in no more than 30 minutes",
      "20-30 minute shrimp dinners",
    ]) {
      expect(statedTags(ask), ask).toEqual(["main", "seafood", "quick"]);
    }
    /* Still only on a page whose own time earns it. */
    const fast = "3 fast shrimp dinners";
    expect(importTags(fast, { ...page, time: minutes(20) })).toContain("quick");
    expect(importTags(fast, { ...page, time: minutes(45) })).not.toContain(
      "quick",
    );
    expect(importTags(fast, page)).not.toContain("quick");
  });

  it("71d: a longer time, a floor, and other fasts are not quick", () => {
    for (const ask of [
      "45-minute shrimp dinners",
      "130 minute shrimp dinners",
      "1 hour 15 minute shrimp dinners",
      "1 hour and 15 minute shrimp dinners",
      "shrimp dinners that take more than 20 minutes",
      "shrimp dinners to break the fast",
      "fast food shrimp dinners",
      "shrimp dinners, nothing fast",
    ]) {
      expect(statedTags(ask), ask).toEqual(["main", "seafood"]);
    }
  });
});

/* ------------------------------------------------------------------ */
/* a03: the course from the page's own category                        */
/* ------------------------------------------------------------------ */

describe("the course from the page's category (65b, a03)", () => {
  it("maps a category cleanly to a course term, or to none", () => {
    for (const [categories, courses] of [
      [["Main Course"], ["main"]],
      [["Dinner"], ["main"]],
      [["Entrée"], ["main"]],
      [["Main Dish Recipes"], ["main"]],
      [["Side Dish"], ["side"]],
      [["Dessert"], ["dessert"]],
      [["Breakfast & Brunch"], ["breakfast"]],
      [["Soups and Stews"], ["soup"]],
      [["Salad"], ["salad"]],
      [["Appetizer", "Snack"], ["snack"]],
      [["Hors d'Oeuvres"], ["snack"]],
      [["Bread"], ["bread"]],
      [["Sauces & Condiments"], ["sauce"]],
      [
        ["Main Course", "Side Dish"],
        ["main", "side"],
      ],
      [["Dinner", "Chicken", "Easy"], ["main"]],
      [["Lunch"], []],
      [["Drinks"], []],
      [["Japanese"], []],
      [["Appetizer", "Main Course", "Side Dish"], []],
    ] as const) {
      expect(categoryCourses(categories), categories.join(", ")).toEqual(
        courses,
      );
    }
  });

  it("fills the course when the ask names none, marked as the page's", () => {
    const reading = importTagReading(
      "3 things to make in a takoyaki pan that I don't already have",
      { name: "Takoyaki", categories: ["Appetizer"] },
    );
    expect(reading).toEqual({
      tags: ["snack"],
      fromPage: ["snack"],
      notes: ["snack from the page's category “Appetizer”"],
    });
    const shrimp = importTagReading("3 shrimp recipes", {
      name: "Garlic Shrimp",
      lines: ["1 lb shrimp"],
      categories: ["Main Course"],
    });
    expect(shrimp.tags).toEqual(["main", "seafood"]);
    expect(shrimp.fromPage).toEqual(["main"]);
  });

  it("never overrides the ask's course, nor writes one the ask rules out", () => {
    expect(
      importTagReading("3 shrimp dinners", {
        name: "Shrimp Cocktail",
        lines: ["1 lb shrimp"],
        categories: ["Appetizer"],
      }),
    ).toMatchObject({ tags: ["main", "seafood"], fromPage: [] });
    expect(
      importTags("3 lentil recipes that aren't soup", {
        name: "Lentil Soup",
        lines: ["1 cup lentils"],
        categories: ["Soup"],
      }),
    ).toEqual(["beans"]);
  });

  it("keeps a note with the tags the content knows (review of #39)", () => {
    expect(
      importTagReading(
        "3 recipes for my wok",
        { name: "Stir-Fry", categories: ["Main Course", "Side Dish"] },
        { known: new Set(["side"]) },
      ),
    ).toEqual({
      tags: ["side"],
      fromPage: ["side"],
      notes: ["side from the page's category “Main Course”, “Side Dish”"],
    });
    expect(
      importTags(
        "3 quick Thai shrimp dinners",
        { name: "Garlic Shrimp", lines: ["1 lb shrimp"], time: minutes(20) },
        { known: new Set(["main", "quick"]) },
      ),
    ).toEqual(["main", "quick"]);
  });

  it("picks among the ask's courses when its name shows none of them", () => {
    const ask = "soup and salad lunches";
    expect(
      importTagReading(ask, { name: "Minestrone", categories: ["Soup"] }),
    ).toMatchObject({ tags: ["soup"], fromPage: ["soup"] });
    /* A category that is none of them stays out. */
    expect(
      importTags(ask, { name: "Minestrone", categories: ["Main Course"] }),
    ).toEqual([]);
  });

  it("reads the page's categories off an inspect answer", () => {
    expect(recipeCategories({ recipeCategory: "Dinner, Main Course" })).toEqual(
      ["Dinner", "Main Course"],
    );
    expect(recipeCategories({ recipeCategory: ["Dessert"] })).toEqual([
      "Dessert",
    ]);
    expect(recipeCategories({ recipeCategory: 42 })).toEqual([]);
    expect(pageCategories({ categories: ["Side Dish"] })).toEqual([
      "Side Dish",
    ]);
    /* An answer from before 65b: its raw node. */
    expect(
      pageCategories({ jsonLd: { recipeCategory: "Appetizer, Snack" } }),
    ).toEqual(["Appetizer", "Snack"]);
    expect(pageCategories({ jsonLd: "{cut" })).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* a05: vegetarian alternatives                                        */
/* ------------------------------------------------------------------ */

describe("a vegetarian choice on a line (65b, a05)", () => {
  it("lets a line that offers a meatless choice stand", () => {
    for (const line of [
      "4 cups chicken or vegetable broth",
      "4 cups stock (chicken or vegetable)",
      "1 cup fat free chicken broth (vegetable broth for vegetarian)",
      "2 tbsp fish sauce (or soy sauce)",
      "2 tsp Worcestershire sauce (or vegan Worcestershire)",
      "4 slices bacon (optional)",
      "Optional: crumbled bacon",
      "2 slices bacon, if using",
      "1 lb ground beef or 2 cans lentils",
      "8 oz pancetta, or use smoked tofu",
      "4 slices bacon (optional), crumbled",
      "1 lb ground beef / 1 lb mushrooms",
    ]) {
      expect(leavesVegetarianChoice(line), line).toBe(true);
    }
  });

  it("is conservative: another meat, or a cut of the same, is no choice", () => {
    for (const line of [
      "1 lb ground beef or turkey",
      "2 chicken breasts, or 4 thighs",
      "1 lb chicken (use thighs or breasts)",
      "2 cups chicken broth",
      "bacon or pancetta",
      /* Review of #39: an optional that is not the item's. */
      "1 lb chicken breasts, pounded thin if desired",
      "2 lb chicken thighs, skin removed if desired",
      "6 cups chicken broth, plus more if desired",
      "1 whole chicken, giblets removed (optional: save for stock)",
      "4 chicken thighs (skin on, optional)",
      /* …a stand-in in another clause, a fraction's slash, bare water. */
      "1/2 lb bacon, diced, fat reserved for the beans",
      "1 lb ground beef (or turkey), browned with onions and mushrooms",
      "1 cup water or chicken stock",
    ]) {
      expect(leavesVegetarianChoice(line), line).toBe(false);
    }
  });

  it("keeps a page vegetarian on such lines, says which, and a meat in the name still counts", () => {
    const ask = "3 vegetarian soups";
    const reading = importTagReading(ask, {
      name: "Baked Spaghetti Squash and Cheese Soup",
      lines: [
        "5 cups cooked spaghetti squash",
        "1 cup fat free chicken broth (vegetable broth for vegetarian)",
      ],
    });
    expect(reading.tags).toEqual(["soup", "vegetarian"]);
    expect(reading.notes).toEqual([
      "vegetarian if you take the meatless choice: “1 cup fat free chicken broth (vegetable broth for vegetarian)” leaves a vegetarian choice",
    ]);
    expect(
      importTags(ask, {
        name: "Chicken Tortilla Soup",
        lines: ["4 cups chicken or vegetable broth"],
      }),
    ).toEqual(["soup"]);
    expect(
      importTags(ask, {
        name: "Bean Soup",
        lines: ["4 cups chicken or vegetable broth", "4 slices bacon"],
      }),
    ).toEqual(["soup"]);
    /* Review of #39: fats, cured meats and fish stocks are meat. */
    expect(
      importTags("3 vegetarian dinners", {
        name: "Spaghetti Carbonara",
        lines: ["1 lb spaghetti", "4 oz guanciale", "3 eggs"],
      }),
    ).toEqual(["main"]);
    expect(
      importTags("vegetarian sides", {
        name: "Refried Beans",
        lines: ["2 cans pinto beans", "2 tbsp lard"],
      }),
    ).toEqual(["side"]);
    expect(
      importTags(ask, {
        name: "Miso Soup",
        lines: ["4 cups dashi", "3 tbsp white miso"],
      }),
    ).toEqual(["soup"]);
    /* 63a's reading stands: plain chicken broth is no vegetarian soup. */
    expect(
      importTags(ask, { name: "Bean Soup", lines: ["2 cups chicken broth"] }),
    ).toEqual(["soup"]);
  });

  it("counts a set of alternatives with a meatless option", () => {
    const recipe = {
      ingredients: [
        { ingredient: "1 onion" },
        { ingredient: "Chicken", type: "heading" as const, choice: "Protein" },
        { ingredient: "1 lb chicken thighs" },
        { ingredient: "Tofu", type: "heading" as const, choice: "Protein" },
        { ingredient: "1 block tofu" },
      ],
      instructions: [
        {
          name: "Chicken",
          choice: "Protein",
          instructions: [{ text: "Sear." }],
        },
        { name: "Tofu", choice: "Protein", instructions: [{ text: "Press." }] },
      ],
    };
    const lines = recipe.ingredients.map((line) => line.ingredient);
    const free = choiceFreeLines(recipe, lines);
    expect(free?.because).toBe("the “Tofu” option of “Protein”");
    expect([...(free?.lines ?? [])].sort()).toEqual([1, 2, 3, 4]);
    expect(
      vegetarianReading({ name: "Curry", lines, choiceFree: free }),
    ).toMatchObject({ vegetarian: true, options: free?.because });
    /* Every option meat: no vegetarian path. */
    const meaty = {
      ...recipe,
      ingredients: recipe.ingredients.map((line) =>
        line.ingredient === "1 block tofu" ? { ingredient: "1 lb pork" } : line,
      ),
    };
    expect(
      choiceFreeLines(
        meaty,
        meaty.ingredients.map((line) => line.ingredient),
      ),
    ).toBeUndefined();
  });
});

describe("where an import's tags come from, in words (65b)", () => {
  it("names the ask's and the page's, and what a page-read tag rests on", () => {
    expect(
      tagSourceWords({ tags: ["main", "seafood"], fromPage: [], notes: [] }),
    ).toBe("main and seafood, from your ask's words");
    expect(
      tagSourceWords({
        tags: ["snack"],
        fromPage: ["snack"],
        notes: ["snack from the page's category “Appetizer”"],
      }),
    ).toBe("snack, from the page's category");
    expect(
      tagSourceWords(
        {
          tags: ["main", "seafood", "quick"],
          fromPage: ["main"],
          notes: [
            "main from the page's category “Dinner”",
            "quick: the page's 20 min",
          ],
        },
        { notes: true },
      ),
    ).toBe(
      "seafood and quick from your ask's words and main from the page's category (quick: the page's 20 min)",
    );
    const item = (tags: string[], fromPage?: string[]) => ({
      url: "https://example.com/a",
      name: "A",
      tags,
      ...(fromPage ? { tagsFromPage: fromPage } : {}),
    });
    expect(
      askTagsLine([item(["snack"], ["snack"]), item(["main"], ["main"])], true),
    ).toBe(
      "Tags, so the meal planner can find them: 1 snack, from the page's category; 2 main, from the page's category.",
    );
  });
});

/* ------------------------------------------------------------------ */
/* a05: retag                                                          */
/* ------------------------------------------------------------------ */

/** The shape of Roger's baked-spaghetti-squash-and-cheese (a copy, not a read). */
const squash = () => ({
  name: "Baked Spaghetti Squash and Cheese",
  tags: ["side", "vegetables", "american", "fall"],
  prepTime: 10,
  cookTime: 95,
  totalTime: 105,
  ingredients: [
    {
      ingredient:
        '<Multiplyable baseNumber="5 1/2" /> cups cooked spaghetti squash',
    },
    { ingredient: "1 tbsp butter" },
    {
      ingredient:
        '<Multiplyable baseNumber="1" /> cup fat free chicken broth (vegetable broth for vegetarian)',
    },
    { ingredient: "2 cups cheddar" },
  ],
  instructions: [{ text: "Bake." }],
});

describe("retag: a recipe's code-read tags read again (65b, a05)", () => {
  it("proposes vegetarian on a savory dish whose meat line offers a choice, and says why", () => {
    const diff = retagRecipe(squash());
    expect(diff.doubts).toEqual([]);
    expect(diff.add).toEqual([
      {
        tag: "vegetarian",
        why: "a savory dish whose name and lines name no meat or fish (vegetarian if you take the meatless choice: “1 cup fat free chicken broth (vegetable broth for vegetarian)” leaves a vegetarian choice)",
      },
    ]);
  });

  it("never proposes vegetarian on sweets, drinks, a meat-tagged dish or one with no course", () => {
    const base = squash();
    for (const tags of [
      ["dessert", "side"],
      ["side", "chicken"],
      ["vegetables"],
      ["side", "drink"],
    ]) {
      expect(retagRecipe({ ...base, tags }).add, tags.join()).toEqual([]);
    }
  });

  it("proposes quick by the recipe's own time, and doubts a quick that takes longer", () => {
    const quick = {
      ...squash(),
      tags: ["side", "vegetarian"],
      totalTime: 25,
    };
    expect(retagRecipe(quick).add).toEqual([
      { tag: "quick", why: "its time is 25 min" },
    ]);
    expect(
      retagRecipe({ ...squash(), tags: ["side", "vegetarian", "quick"] })
        .doubts,
    ).toEqual([{ tag: "quick", why: "its time is 1 h 45 min" }]);
  });

  it("doubts a vegetarian with meat on a line, and an ingredient tag no line shows", () => {
    const diff = retagRecipe({
      name: "Weeknight Soup",
      tags: ["soup", "vegetarian", "beans", "House"],
      ingredients: [
        { ingredient: "4 slices bacon" },
        { ingredient: "1 lb green beans" },
      ],
    });
    expect(diff.doubts).toEqual([
      {
        tag: "vegetarian",
        why: "“4 slices bacon” names meat or fish, with no vegetarian choice",
      },
      { tag: "beans", why: "neither its name nor a line names it" },
    ]);
    /* Never more than code's vocabulary: "House" is a person's. */
    expect(diff.add).toEqual([]);
  });

  it("applies the adds, and takes a doubt off only when asked", () => {
    const diff = {
      add: [{ tag: "vegetarian", why: "" }],
      doubts: [{ tag: "quick", why: "" }],
    };
    expect(retaggedTags(["Side", "Quick", "fall"], diff)).toEqual([
      "Side",
      "Quick",
      "fall",
      "vegetarian",
    ]);
    expect(
      retaggedTags(["Side", "Quick", "fall"], diff, { remove: true }),
    ).toEqual(["Side", "fall", "vegetarian"]);
  });

  it("adds only a tag the content knows (review of #39)", () => {
    expect(
      retagRecipe(
        { ...squash(), totalTime: 20 },
        { known: new Set(["quick"]) },
      ).add.map((change) => change.tag),
    ).toEqual(["quick"]);
  });

  it("reads only the tags asked for", () => {
    expect(
      retagRecipe({ ...squash(), totalTime: 20 }, { only: ["quick"] }).add.map(
        (change) => change.tag,
      ),
    ).toEqual(["quick"]);
  });
});

function fakeBackend(recipes: Record<string, Record<string, unknown>>) {
  const writes: { slug: string; patch: Record<string, unknown> }[] = [];
  const backend = {
    async getRecipe(slug: string) {
      const recipe = recipes[slug];
      if (!recipe) throw new Error(`No recipe at slug "${slug}"`);
      return { slug, path: "", url: "", recipe: structuredClone(recipe) };
    },
    async listTerms() {
      return {
        total: 2,
        more: false,
        terms: ["vegetarian", "quick"].map((slug) => ({
          slug,
          label: slug,
          count: 0,
          record: true,
        })),
      };
    },
    async listRecipes() {
      return {
        recipes: Object.keys(recipes).map((slug) => ({ slug })),
        more: false,
      };
    },
    async updateRecipe(slug: string, patch: Record<string, unknown>) {
      writes.push({ slug, patch });
      return { slug, date: 0, path: "", url: "" };
    },
  } as unknown as CuratorBackend;
  return { backend, writes };
}

describe("recipes retag (65b, a05)", () => {
  const recipes = () => ({
    squash: squash(),
    soup: {
      name: "Weeknight Soup",
      tags: ["soup", "vegetarian"],
      ingredients: [{ ingredient: "4 slices bacon" }],
    },
    plain: { name: "Lemon Bars", tags: ["dessert"] },
  });

  it("writes nothing without --apply, and lists the adds and doubts", async () => {
    const { backend, writes } = fakeBackend(recipes());
    const result = await retag(backend, ["squash", "soup", "plain", "gone"]);
    expect(writes).toEqual([]);
    expect(result.scanned).toBe(4);
    expect(
      result.recipes.map((row) => [row.slug, row.outcome, row.tags]),
    ).toEqual([
      [
        "squash",
        "changed",
        ["side", "vegetables", "american", "fall", "vegetarian"],
      ],
      ["soup", "unchanged", ["soup", "vegetarian"]],
      ["gone", "missing", undefined],
    ]);
  });

  it("writes the adds with --apply, one update per recipe, and leaves a doubt", async () => {
    const { backend, writes } = fakeBackend(recipes());
    await retag(backend, ["squash", "soup"], { apply: true });
    expect(writes).toEqual([
      {
        slug: "squash",
        patch: {
          tags: ["side", "vegetables", "american", "fall", "vegetarian"],
        },
      },
    ]);
  });

  it("takes the doubts off with --remove", async () => {
    const { backend, writes } = fakeBackend(recipes());
    await retag(backend, ["soup"], { apply: true, remove: true });
    expect(writes).toEqual([{ slug: "soup", patch: { tags: ["soup"] } }]);
  });
});
