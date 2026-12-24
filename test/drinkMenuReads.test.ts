// @vitest-environment node
//
// What the guests' menu may say about a drink, and what the menu maker lists,
// with the cached readers mocked.
import { describe, expect, it, vi } from "vitest";
import type { TermTree } from "@discontent/cms/taxonomies/tree";

const TREE: TermTree = {
  drink: { label: "Drink", children: ["sour", "zero-proof"] },
  sour: { label: "Sour", parent: "drink", children: [] },
  "zero-proof": {
    label: "Zero-proof",
    parent: "drink",
    children: [],
    aliases: ["Mocktails"],
  },
  spirit: { label: "Spirit & base", children: ["gin"] },
  gin: { label: "Gin", parent: "spirit", children: [] },
};

const row = (slug: string, date: number, name: string, tags: string[]) => ({
  slug,
  date,
  name,
  tags,
});
const GIMLET = row("gimlet", 3, "Gimlet (Example)", ["drink", "gin", "sour"]);
const COOLER = row("cooler", 2, "Cucumber Cooler", ["drink", "mocktails"]);
const ROWS: Record<string, { label: string; items: unknown[] }> = {
  drink: { label: "drink", items: [GIMLET, COOLER] },
  sour: { label: "sour", items: [GIMLET] },
  gin: { label: "gin", items: [GIMLET] },
  mocktails: { label: "mocktails", items: [COOLER] },
};

const RECIPES: Record<string, unknown> = {
  gimlet: {
    ...GIMLET,
    description: "From a private note.",
    source: { url: "https://example.com/gimlet" },
    ingredients: [
      { ingredient: "2 oz gin" },
      { ingredient: "1 oz lime juice" },
    ],
    instructions: [{ text: "Shake." }],
    drink: { method: "shake", glass: "coupe" },
  },
  cooler: {
    ...COOLER,
    ingredients: [{ ingredient: "4 cucumber slices" }],
  },
  "gin-soup": { name: "Gin Soup", tags: ["gin"], ingredients: [] },
};

const GROUPS: Record<string, unknown> = {
  nye: { name: "New Year's Eve", items: [{ recipe: "ham" }, { group: "bar" }] },
  bar: {
    name: "The Bar",
    items: [{ recipe: "gimlet" }, { recipe: "cooler" }, { recipe: "gimlet" }],
  },
  dinners: { name: "Dinners", items: [{ recipe: "ham" }] },
};

vi.mock(
  "../websites/recipe-website/common/controller/data/readRecipeTagIndex",
  () => ({
    recipeTagReads: {
      byTerm: { readKey: async (key: string) => ROWS[key] ?? null },
    },
  }),
);
vi.mock(
  "../websites/recipe-website/common/controller/data/readTagTerms",
  () => ({
    tagTermReads: { tree: { read: async () => TREE } },
  }),
);
vi.mock(
  "../websites/recipe-website/common/controller/data/readRecipeItem",
  () => ({
    recipeItems: { read: async (slug: string) => RECIPES[slug] ?? null },
  }),
);
vi.mock(
  "../websites/recipe-website/common/controller/data/readGroupItem",
  () => ({
    groupItems: { read: async (slug: string) => GROUPS[slug] ?? null },
  }),
);
vi.mock(
  "../websites/recipe-website/common/controller/data/readGroupPages",
  () => ({
    groupPages: {
      readHead: async () => ({
        items: Object.entries(GROUPS).map(([slug, group]) => ({
          slug,
          name: (group as { name: string }).name,
        })),
      }),
    },
  }),
);
const FORMER: Record<string, string> = {
  "old-gimlet": "gimlet",
  "old-soup": "gin-soup",
};
vi.mock(
  "../websites/recipe-website/common/controller/data/readFormerSlugs",
  () => ({
    allRecipeFormerSlugs: async () => FORMER,
    currentRecipeSlug: async (slug: string) => FORMER[slug],
  }),
);

const { readDrinkMenu, readGuestDrink, readGuestDrinkSlugs } =
  await import("../websites/recipe-website/common/controller/data/readDrinkMenu");

const { readDrinkRound } =
  await import("../websites/recipe-website/common/controller/data/readDrinkRound");

describe("what a guest is told about a drink", () => {
  it("is its name, what's in it and its glass, and nothing else", async () => {
    expect(await readGuestDrink("gimlet")).toEqual({
      name: "Gimlet",
      in: ["gin", "lime juice"],
      glass: "coupe",
    });
  });

  it("marks zero-proof by the term, its aliases too", async () => {
    expect(await readGuestDrink("cooler")).toEqual({
      name: "Cucumber Cooler",
      in: ["cucumber slices"],
      zeroProof: true,
    });
  });

  it("is nothing for a recipe that isn't a drink", async () => {
    expect(await readGuestDrink("gin-soup")).toBeNull();
    expect(await readGuestDrink("old-soup")).toBeNull();
    expect(await readGuestDrink("nope")).toBeNull();
  });

  it("is there under a slug the drink was renamed from", async () => {
    expect(await readGuestDrinkSlugs()).toEqual([
      "gimlet",
      "cooler",
      "old-gimlet",
    ]);
    expect((await readGuestDrink("old-gimlet"))?.name).toBe("Gimlet");
  });
});

describe("what the menu maker lists", () => {
  it("is every drink by name, and the plans that have drinks, nested ones too", async () => {
    expect(await readDrinkMenu()).toEqual({
      drinks: [
        {
          slug: "cooler",
          name: "Cucumber Cooler",
          menuName: "Cucumber Cooler",
          in: ["cucumber slices"],
          meta: [],
          zeroProof: true,
        },
        {
          slug: "gimlet",
          name: "Gimlet (Example)",
          menuName: "Gimlet",
          in: ["gin", "lime juice"],
          meta: ["Gin", "Sour"],
          zeroProof: false,
        },
      ],
      plans: [
        { slug: "nye", name: "New Year's Eve", drinks: ["gimlet", "cooler"] },
        { slug: "bar", name: "The Bar", drinks: ["gimlet", "cooler"] },
      ],
    });
  });
});

describe("what a round is made from", () => {
  it("is every drink, with its pours and how it is made", async () => {
    const drinks = await readDrinkRound();
    expect(drinks.map(({ slug }) => slug)).toEqual(["gimlet", "cooler"]);
    expect(drinks[0]).toMatchObject({
      name: "Gimlet",
      method: "shake",
      glass: "coupe",
      steps: ["Shake."],
    });
  });
});
