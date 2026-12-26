import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * `readInSeason` keeps the book's match while nothing is written, and reads it
 * again after a write, whether the content stamp answers at once or later.
 */

const state = vi.hoisted(() => ({
  stamp: "",
  later: false,
  reads: 0,
  recipes: [] as { slug: string; name: string; ingredients: string[] }[],
}));

vi.mock("@discontent/cms/lmdb/contentStamp", () => ({
  readContentStamps: () => {
    const stamps = { recipes: state.stamp };
    return state.later ? Promise.resolve(stamps) : stamps;
  },
}));
vi.mock("recipe-website-common/controller/data/read", () => ({
  getSearchCorpus: async () => {
    state.reads += 1;
    return { recipes: [...state.recipes], more: false };
  },
}));
vi.mock("recipe-website-common/controller/data/uncachedTagReads", () => ({
  uncachedTagReads: { tree: async () => ({}) },
}));

const { readInSeason } =
  await import("recipe-website-common/controller/data/readInSeason");

const apples = async () =>
  (await readInSeason("new-england"))
    .find(({ key }) => key === "apples")
    ?.recipes.map(({ slug }) => slug);

describe.each([
  ["at once", false],
  ["later", true],
])("with a stamp that answers %s", (name, later) => {
  beforeEach(() => {
    Object.assign(state, {
      stamp: `${name} 1`,
      later,
      reads: 0,
      recipes: [{ slug: "pie", name: "Apple Pie", ingredients: ["6 apples"] }],
    });
  });

  it("reads the book once, and again after a write", async () => {
    expect(await apples()).toEqual(["pie"]);
    expect(await apples()).toEqual(["pie"]);
    expect(state.reads).toBe(1);

    state.recipes = [
      { slug: "crisp", name: "Apple Crisp", ingredients: ["6 apples"] },
    ];
    state.stamp = `${name} 2`;
    expect(await apples()).toEqual(["crisp"]);
    expect(state.reads).toBe(2);
  });
});
