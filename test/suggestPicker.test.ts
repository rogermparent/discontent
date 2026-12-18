import { describe, expect, it } from "vitest";
import { exportFooterItems } from "recipe-website-common/components/AppLayout/siteNav";
import type { Recipe } from "recipe-website-common/controller/types";
import {
  peopleScale,
  readBook,
  readWish,
  seededDraw,
  suggest,
  swapPick,
  WEEKNIGHT_MINUTES,
  type SuggestOptions,
  type SuggestRecipe,
} from "recipe-website-common/util/suggestPicker";
import {
  SUGGEST_PLAN,
  suggestExtra,
  suggestRecipeSource,
  suggestShoppingSources,
} from "recipe-website-common/util/suggestSources";
import {
  collectShoppingAdd,
  sourcesReads,
  type ShoppingRecipeSource,
} from "recipe-website-common/util/shoppingAdd";
import buildRecipeIndexValue from "recipe-website-common/controller/buildIndexValue";

/*
 * 67b: Suggestions without a model — the picker over the search corpus's
 * fields, and the baked extras "Add all to a list" reads.
 */

const r = (
  slug: string,
  name: string,
  tags: string[],
  totalTime?: number,
  ingredients: string[] = [],
): SuggestRecipe => ({
  slug,
  name,
  tags,
  ...(totalTime !== undefined ? { totalTime } : {}),
  ingredients,
});

const RECIPES: SuggestRecipe[] = [
  r("salmon", "Lemon Garlic Salmon", ["main", "seafood"], 25, [
    "2 salmon fillets",
    "1 lemon",
  ]),
  r("scampi", "Shrimp Scampi", ["main", "seafood", "pasta", "italian"], 30, [
    "1 lb shrimp",
    "12 oz linguine",
  ]),
  r("cod", "Baked Cod", ["main", "seafood"], 35, ["4 cod fillets"]),
  r("tacos", "Black Bean Tacos", ["main", "beans", "vegetarian"], 25, [
    "2 cans black beans",
    "8 corn tortillas",
  ]),
  r("dal", "Red Lentil Dal", ["main", "beans", "vegetarian", "indian"], 40, [
    "1 cup red lentils",
    "4 cups spinach",
  ]),
  r("thighs", "Chicken Thighs", ["main", "chicken"], 50, [
    "8 chicken thighs",
    "1 bunch kale",
  ]),
  r("fajitas", "Sheet Pan Fajitas", ["main", "chicken", "quick"], undefined, [
    "1 1/2 lb chicken breast",
    "3 bell peppers",
  ]),
  r("risotto", "Mushroom Risotto", ["main", "vegetarian", "italian"], 60, [
    "1 lb mushrooms",
    "1 1/2 cups arborio rice",
  ]),
  r("chili", "Beef Chili", ["main", "beef", "soup"], 120, [
    "2 lb ground beef",
    "2 cans kidney beans",
  ]),
  r(
    "greens-soup",
    "White Bean and Greens Soup",
    ["soup", "beans", "vegetables"],
    45,
    ["2 cans white beans", "1 bunch chard"],
  ),
  r("bean-salad", "Three Bean Salad", ["salad", "beans"], 15, [
    "1 can chickpeas",
  ]),
  r("green-salad", "Green Salad", ["salad"], 10, ["1 head lettuce"]),
  r("cookies", "Chocolate Chip Cookies", ["dessert"], 30, ["2 cups flour"]),
  r("negroni", "Negroni", ["drink", "gin"], 5, ["1 oz gin"]),
  r("omelette", "Spanish Omelette", [], 40, ["6 eggs", "1 lb potatoes"]),
];

const BOOK = readBook(RECIPES);

const week = (over: Partial<SuggestOptions> = {}): SuggestOptions => ({
  what: "week",
  count: 5,
  kinds: [],
  weeknight: false,
  wishes: [],
  seed: 1,
  ...over,
});

const slugs = (options: SuggestOptions) =>
  suggest(BOOK, options).picks.map((pick) => pick.slug);

describe("67b: the picker", () => {
  it("is deterministic with a seed, and another seed draws another set", () => {
    expect(slugs(week())).toEqual(slugs(week()));
    expect(slugs(week({ seed: 42 }))).toEqual(slugs(week({ seed: 42 })));
    const sets = new Set(
      [1, 2, 3, 4, 5, 6].map((seed) => slugs(week({ seed })).join()),
    );
    expect(sets.size).toBeGreaterThan(1);
    expect(seededDraw(7, "a")).toBe(seededDraw(7, "a"));
    expect(seededDraw(7, "a")).not.toBe(seededDraw(8, "a"));
  });

  it("never picks one recipe twice, and says when fewer fit", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const picks = slugs(week({ count: 7, seed }));
      expect(new Set(picks).size).toBe(picks.length);
      expect(picks).toHaveLength(7);
    }
    const few = suggest(
      BOOK,
      week({ count: 7, wishes: [{ text: "seafood", must: true }] }),
    );
    expect(few.picks).toHaveLength(3);
    expect(new Set(few.picks.map((p) => p.slug)).size).toBe(3);
  });

  it("a week is dinners: no dessert, no drink, no side salad; a bean salad is", () => {
    const dinners = BOOK.filter((entry) => entry.dinner).map(
      (entry) => entry.recipe.slug,
    );
    expect(dinners).not.toContain("cookies");
    expect(dinners).not.toContain("negroni");
    expect(dinners).not.toContain("green-salad");
    expect(dinners).toContain("bean-salad");
    /* No course at all: it may be a dinner. */
    expect(dinners).toContain("omelette");
    /* A few dishes: any food, never a drink. */
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(
        slugs({ ...week({ seed, count: 10 }), what: "dishes" }),
      ).not.toContain("negroni");
    }
  });

  it("kinds are quotas: fish twice is two different seafood picks", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const result = suggest(
        BOOK,
        week({ seed, kinds: ["fish twice", "a bean or lentil dinner"] }),
      );
      const fish = result.picks.filter((pick) => pick.fills === "fish twice");
      expect(fish).toHaveLength(2);
      expect(new Set(fish.map((pick) => pick.slug)).size).toBe(2);
      for (const pick of fish) {
        expect(["salmon", "scampi", "cod"]).toContain(pick.slug);
        expect(pick.why).toContain("fish twice");
      }
      expect(result.kinds).toEqual([
        { kind: "fish twice", needs: 2, met: 2, ok: true, over: false },
        expect.objectContaining({
          kind: "a bean or lentil dinner",
          ok: true,
        }),
      ]);
    }
  });

  it("a quota that needs more picks than there are is left out", () => {
    const result = suggest(
      BOOK,
      week({ count: 1, kinds: ["fish twice", "a couple of meatless nights"] }),
    );
    expect(result.picks).toHaveLength(1);
    expect(result.kinds.map((kind) => [kind.kind, kind.over])).toEqual([
      ["fish twice", true],
      ["a couple of meatless nights", true],
    ]);
  });

  it("a meatless quota counts vegetarian dinners; lots of greens is weighed", () => {
    const result = suggest(
      BOOK,
      week({ kinds: ["a couple of meatless nights", "lots of greens"] }),
    );
    const meatless = result.picks.filter(
      (pick) => pick.fills === "a couple of meatless nights",
    );
    expect(meatless).toHaveLength(2);
    for (const pick of meatless) {
      expect(["tacos", "dal", "risotto"]).toContain(pick.slug);
    }
    const greens = result.kinds.find((kind) => kind.kind === "lots of greens");
    expect(greens?.needs).toBeUndefined();
    /* Weighed: over many draws the greens soup comes up more often. */
    const times = (kinds: string[]) =>
      Array.from({ length: 40 }, (_, seed) =>
        slugs(week({ seed, count: 3, kinds })),
      ).filter((picks) => picks.includes("greens-soup")).length;
    expect(times(["lots of greens"])).toBeGreaterThan(times([]));
  });

  it("weeknight is 45 minutes or less by the times, or quick with none", () => {
    for (const seed of [1, 2, 3, 4]) {
      const result = suggest(BOOK, week({ seed, weeknight: true, count: 7 }));
      for (const pick of result.picks) {
        const entry = BOOK.find((e) => e.recipe.slug === pick.slug)!;
        if (entry.minutes !== undefined) {
          expect(entry.minutes).toBeLessThanOrEqual(WEEKNIGHT_MINUTES);
          expect(pick.why).toContain(`${entry.minutes} min`);
        } else {
          expect(entry.tags.has("quick")).toBe(true);
          expect(pick.why).toContain("quick");
        }
      }
      const all = result.picks.map((pick) => pick.slug);
      expect(all).not.toContain("chili");
      expect(all).not.toContain("risotto");
      expect(all).not.toContain("thighs");
    }
  });

  it("a wish is met by a tag, the name or a line, as a whole word", () => {
    const one = (text: string) =>
      suggest(BOOK, {
        ...week({ count: 10 }),
        what: "dishes",
        wishes: [{ text, must: true }],
      }).picks.map((pick) => pick.slug);
    /* A tag. */
    expect(one("Italian").sort()).toEqual(["risotto", "scampi"]);
    /* The name. */
    expect(one("risotto")).toEqual(["risotto"]);
    /* A line, plural or singular. */
    expect(one("kale")).toEqual(["thighs"]);
    expect(one("lentils")).toEqual(["dal"]);
    expect(one("made with spinach")).toEqual(["dal"]);
    /* A whole word: "cod" is not in "avocado". */
    expect(one("cod")).toEqual(["cod"]);
    /* Why says where. */
    const why = suggest(BOOK, {
      ...week(),
      wishes: [{ text: "spinach", must: true }],
    }).picks[0].why;
    expect(why).toContain("with spinach");
  });

  it("'no X' leaves out what X meets; a nice wish is weighed, not held", () => {
    expect(readWish("no mushrooms")).toEqual({
      term: "mushrooms",
      without: true,
    });
    for (const seed of [1, 2, 3]) {
      const picks = slugs(
        week({ seed, count: 7, wishes: [{ text: "no chicken", must: true }] }),
      );
      expect(picks).not.toContain("thighs");
      expect(picks).not.toContain("fajitas");
    }
    const nice = suggest(
      BOOK,
      week({ count: 3, wishes: [{ text: "chicken", must: false }] }),
    );
    expect(nice.picks).toHaveLength(3);
    expect(nice.wishes[0]).toMatchObject({ must: false, matches: 2 });
  });

  it("a tag reaches the terms above it", () => {
    const book = readBook(
      [r("poke", "Poke Bowl", ["salmon-dishes", "main"], 20)],
      [
        { slug: "seafood", label: "Seafood" },
        { slug: "salmon-dishes", label: "Salmon dishes", parent: "seafood" },
      ],
    );
    expect(book[0].tags.has("seafood")).toBe(true);
    expect(book[0].kinds).toContain("seafood");
  });

  it("Swap keeps a quota's kind, finds another, and says when none is left", () => {
    const options = week({ count: 2, kinds: ["fish twice"] });
    const result = suggest(BOOK, options);
    const at = result.picks.findIndex((pick) => pick.fills === "fish twice");
    const old = result.picks[at].slug;
    const swapped = swapPick(BOOK, options, result.picks, at, new Set([old]));
    expect(swapped).toBeDefined();
    const now = swapped!.picks[at];
    expect(now.slug).not.toBe(old);
    expect(now.fills).toBe("fish twice");
    expect(["salmon", "scampi", "cod"]).toContain(now.slug);
    /* The rest stay as they were. */
    swapped!.picks.forEach((pick, index) => {
      if (index !== at) expect(pick).toEqual(result.picks[index]);
    });
    expect(new Set(swapped!.picks.map((p) => p.slug)).size).toBe(2);
    /* Three fish: the other two are taken or seen, so nothing is left. */
    const seen = new Set(["salmon", "scampi", "cod"]);
    expect(swapPick(BOOK, options, swapped!.picks, at, seen)).toBeUndefined();
  });

  it("people scale a recipe from its servings, to the nearest half", () => {
    expect(peopleScale(2, 4)).toBe("1/2");
    expect(peopleScale(4, 4)).toBeUndefined();
    expect(peopleScale(6, 4)).toBe("3/2");
    expect(peopleScale(8, 4)).toBe("2");
    expect(peopleScale(1, 8)).toBe("1/2");
    expect(peopleScale(2, undefined)).toBeUndefined();
  });
});

const FULL: Recipe = {
  name: "Chili",
  date: 1,
  recipeYield: "8 servings",
  ingredients: [
    { ingredient: "For the chili", type: "heading" },
    { ingredient: '<Multiplyable baseNumber="2" /> lb ground **beef**' },
    { ingredient: "1 batch [cornbread](/recipe/cornbread)" },
    { ingredient: "Salt, to taste" },
  ],
  instructions: [{ text: "Brown the beef." }, { text: "Simmer." }],
};
const CORNBREAD: Recipe = {
  name: "Cornbread",
  date: 2,
  recipeYield: "9 squares",
  ingredients: [{ ingredient: '<Multiplyable baseNumber="1" /> cup cornmeal' }],
  instructions: [{ text: "Bake." }],
};
const DOUGH: Recipe = {
  name: "Everything Dough",
  date: 3,
  ingredients: [
    { ingredient: "500 g bread flour" },
    { ingredient: "For the bagels", type: "heading", choice: "Then make" },
    { ingredient: "2 tbsp molasses" },
    { ingredient: "For the pretzels", type: "heading", choice: "Then make" },
    { ingredient: "1/4 cup baking soda" },
  ],
  instructions: [
    { name: "Dough", instructions: [{ text: "Mix." }] },
    {
      name: "Bagels",
      choice: "Then make",
      instructions: [{ text: "Boil with the molasses." }],
    },
    {
      name: "Pretzels",
      choice: "Then make",
      instructions: [{ text: "Dip in the soda bath." }],
    },
  ],
};
const WHOLE = { chili: FULL, cornbread: CORNBREAD, dough: DOUGH };

/** Each recipe rebuilt as the page does: its index fields and its extras. */
function rebuilt(): Record<string, ShoppingRecipeSource> {
  return Object.fromEntries(
    Object.entries(WHOLE).map(([slug, recipe]) => {
      const indexed = buildRecipeIndexValue(recipe);
      return [
        slug,
        suggestRecipeSource(
          {
            name: indexed.name,
            lines: indexed.ingredients,
            headings: indexed.ingredientHeadings,
          },
          suggestExtra(recipe),
        ),
      ];
    }),
  );
}

describe("67b: the baked extras", () => {
  it("keep a linking line as written, steps only where they make alternatives, the servings", () => {
    expect(suggestExtra(FULL)).toEqual({
      servings: 8,
      links: { 2: "1 batch [cornbread](/recipe/cornbread)" },
    });
    expect(suggestExtra(DOUGH)).toEqual({
      choices: { 1: "Then make", 3: "Then make" },
      instructions: DOUGH.instructions,
    });
    /* Nothing to keep: no entry at all. */
    expect(
      suggestExtra({
        name: "Toast",
        date: 4,
        ingredients: [{ ingredient: "bread" }],
      }),
    ).toBeUndefined();
  });

  it("a rebuilt recipe adds exactly what the whole one adds", async () => {
    const add = async (
      recipes: Record<string, ShoppingRecipeSource>,
      recipe: string,
      picks?: Record<string, string>,
    ) => {
      let id = 0;
      return collectShoppingAdd(
        { recipe, scale: "3/2", ...(picks ? { picks } : {}) },
        sourcesReads({ recipes, groups: {} }),
        { newId: () => `id${id++}` },
      );
    };
    const again = rebuilt();
    for (const [slug, picks] of [
      ["chili", undefined],
      ["cornbread", undefined],
      ["dough", undefined],
      ["dough", { "then-make": "pretzels" }],
    ] as const) {
      const whole = await add(WHOLE, slug, picks);
      expect(whole.added.length).toBeGreaterThan(0);
      expect(await add(again, slug, picks)).toEqual(whole);
    }
  });

  it("the picks go on as one plan, each at its scale", async () => {
    let id = 0;
    const outcome = await collectShoppingAdd(
      { group: SUGGEST_PLAN },
      sourcesReads(
        suggestShoppingSources(rebuilt(), [
          { slug: "chili", scale: "1/2" },
          { slug: "gone" },
        ]),
      ),
      { newId: () => `id${id++}` },
    );
    const beef = outcome.added.find((item) => item.text.includes("beef"));
    expect(beef?.scale).toBe("1/2");
    /* The sub-recipe's line comes through the link. */
    expect(outcome.added.some((item) => item.text.includes("cornmeal"))).toBe(
      true,
    );
    expect(outcome.warnings.join(" ")).toContain("gone");
  });
});

describe("67b: where Suggestions is linked", () => {
  it("the export's footer has it; the editor's has none", () => {
    expect(exportFooterItems(true)).toEqual([
      { name: "Suggestions", href: "/suggest" },
    ]);
    expect(exportFooterItems(false)).toEqual([]);
  });
});
