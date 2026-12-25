// @vitest-environment node
//
// What the recipe page reads for "What goes with this", with the content
// readers mocked: which plans count, that the steps are read, and that the
// shelf is read again only once the content has moved.
import { beforeEach, describe, expect, it, vi } from "vitest";

const recipe = (
  slug: string,
  name: string,
  tags: string[],
  rest: Record<string, unknown> = {},
) => ({ slug, name, tags, date: 1, ingredients: [], ...rest });

const RECIPES = [
  recipe("pernil", "Pernil", ["main", "pork"], {
    ingredientRecipeLinks: [{ line: 0, slug: "sofrito-slaw" }],
  }),
  recipe("rice", "Yellow Rice", ["side"], { image: "rice.jpg" }),
  recipe("mash", "Mashed Potatoes", ["side"]),
  recipe("slaw", "Green Slaw", ["salad"]),
  recipe("sofrito-slaw", "Sofrito Slaw", ["salad"], { totalTime: 5 }),
  recipe("rickey", "Rickey", ["drink"]),
];
const STEPS: Record<string, string> = {
  pernil: "Roast in a 325°F oven.",
  slaw: "Shred the cabbage and toss.",
};
const PLANS: Record<string, unknown> = {
  /* A week: the mash is Tuesday's, the rice this dish's own night. */
  week: {
    items: [
      { recipe: "pernil", label: "Mon · Dinner" },
      { recipe: "rice", label: "Mon · Dinner" },
      { recipe: "mash", label: "Tue · Dinner" },
    ],
  },
  /* One meal: its labels are courses. */
  christmas: {
    items: [
      { recipe: "pernil", label: "Main" },
      { recipe: "rice", label: "Side" },
      { recipe: "rickey", label: "Drink" },
    ],
  },
  pork: { items: [{ recipe: "pernil" }, { recipe: "mash" }] },
};

const state = vi.hoisted(() => ({ stamp: "1", reads: 0 }));

vi.mock("@discontent/cms/lmdb/contentStamp", () => ({
  readContentStamps: () => ({ recipes: state.stamp }),
}));
vi.mock("@discontent/cms/content/readContentFile", () => ({
  readContentFileOrNull: async ({ slug }: { slug: string }) =>
    STEPS[slug] ? { instructions: [{ text: STEPS[slug] }] } : null,
}));
vi.mock("../websites/recipe-website/common/controller/data/read", () => ({
  getSearchCorpus: async () => {
    state.reads += 1;
    return { recipes: RECIPES, more: false };
  },
}));
vi.mock(
  "../websites/recipe-website/common/controller/data/uncachedTagReads",
  () => ({ uncachedTagReads: { tree: async () => ({}) } }),
);
vi.mock(
  "../websites/recipe-website/common/controller/data/readGroupItem",
  () => ({ groupItems: { read: async (slug: string) => PLANS[slug] ?? null } }),
);
vi.mock(
  "../websites/recipe-website/common/controller/data/readGroupsByRecipe",
  () => ({
    groupsByRecipeReads: {
      read: async () => ({
        pernil: [
          { slug: "week", kind: "meal-plan" },
          { slug: "christmas", kind: "meal-plan" },
          { slug: "christmas", kind: "meal-plan" },
          { slug: "pork", kind: "collection" },
        ],
      }),
    },
  }),
);

const { readGoesWith } =
  await import("../websites/recipe-website/common/controller/data/readGoesWith");

beforeEach(() => {
  state.reads = 0;
});

describe("readGoesWith", () => {
  it("counts the plans that serve both at one meal, never a collection", async () => {
    expect(await readGoesWith("pernil", { yours: true })).toEqual([
      {
        slot: "side",
        picks: [
          {
            slug: "rice",
            name: "Yellow Rice",
            image: "rice.jpg",
            why: "On two of your plans with this",
          },
        ],
      },
      {
        slot: "vegetable",
        picks: [
          { slug: "slaw", name: "Green Slaw", why: "Cold, and needs no oven" },
        ],
      },
      {
        slot: "drink",
        picks: [
          {
            slug: "rickey",
            name: "Rickey",
            why: "On one of your plans with this",
          },
        ],
      },
    ]);
  });

  it("speaks of plans, not yours, to a visitor", async () => {
    const [side] = await readGoesWith("pernil");
    expect(side.picks[0].why).toBe("On two plans with this");
  });

  it("reads the book again only once the content has moved", async () => {
    await readGoesWith("pernil");
    expect(state.reads).toBe(0);
    state.stamp = "2";
    await Promise.all([readGoesWith("pernil"), readGoesWith("rice")]);
    expect(state.reads).toBe(1);
  });

  it("has nothing for a side", async () => {
    expect(await readGoesWith("rice")).toEqual([]);
  });
});
