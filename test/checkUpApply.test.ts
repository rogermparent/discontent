// @vitest-environment node
//
// 71b: `recipes check-up-apply`, a reviewed list of missing servings, times
// and tags stored a recipe at a time. A fake backend records each update, so
// "only what is still empty", "edited since is skipped" and "a dry run writes
// nothing" are counted rather than assumed.

import { describe, expect, it } from "vitest";

import {
  checkUpApply,
  parseCheckUp,
} from "../websites/recipe-website/editor/cli/commands/checkUpApply";
import type { CuratorBackend } from "../websites/recipe-website/editor/cli/backend/types";

const MP4 = "https://media.example/stew.mp4";

function fakeBackend(recipes: Record<string, Record<string, unknown>>) {
  const writes: {
    slug: string;
    patch: Record<string, unknown>;
    dryRun: boolean;
  }[] = [];
  const backend = {
    async getRecipe(slug: string) {
      const recipe = recipes[slug];
      if (!recipe) throw new Error(`No recipe at slug "${slug}"`);
      return { slug, path: "", url: "", recipe: structuredClone(recipe) };
    },
    async updateRecipe(
      slug: string,
      patch: Record<string, unknown>,
      { dryRun = false }: { dryRun?: boolean } = {},
    ) {
      if (recipes[slug].refuses) throw new Error("no");
      writes.push({ slug, patch, dryRun });
      return { slug, date: 0, path: "", url: "" };
    },
  } as unknown as CuratorBackend;
  return { backend, writes };
}

const file = parseCheckUp({
  recipes: [
    {
      slug: "stew",
      changes: [
        {
          field: "recipeYield",
          now: null,
          proposed: '<Multiplyable baseNumber="4" /> servings',
          how: "worked",
        },
        { field: "prepTime", now: null, proposed: 10, how: "guess" },
        { field: "cookTime", now: null, proposed: 60, how: "guess" },
        { field: "totalTime", now: null, proposed: 70, how: "guess" },
        { field: "tags", now: null, proposed: ["main", "beef"] },
        { field: "video", now: MP4, proposed: null },
      ],
    },
    {
      slug: "pork",
      changes: [
        { field: "totalTime", now: 60, proposed: 550, how: "correction" },
        { field: "tags", now: ["main", "quick"], proposed: ["main"] },
      ],
    },
  ],
});

const stored = () => ({
  stew: { name: "Stew", recipeYield: " ", video: MP4 },
  pork: { name: "Pork", totalTime: 60, tags: ["quick", "main", "pork"] },
});

describe("check-up-apply", () => {
  it("fills what is empty and corrects what still says so, one update each", async () => {
    const { backend, writes } = fakeBackend(stored());
    const result = await checkUpApply(backend, file, { apply: true });
    expect(writes).toEqual([
      {
        slug: "stew",
        dryRun: false,
        patch: {
          recipeYield: '<Multiplyable baseNumber="4" /> servings',
          prepTime: 10,
          cookTime: 60,
          totalTime: 70,
          tags: ["main", "beef"],
          videoUrl: null,
          pageVideo: true,
        },
      },
      {
        slug: "pork",
        dryRun: false,
        /* The tag added since the review stays. */
        patch: { totalTime: 550, tags: ["main", "pork"] },
      },
    ]);
    expect(result.totals).toMatchObject({ changed: 2, values: 8, skipped: 0 });
    expect(result.recipes[0].changes[0]).toBe("yield: none → 4 servings");
  });

  it("is a dry run unless asked to apply", async () => {
    const { backend, writes } = fakeBackend(stored());
    const result = await checkUpApply(backend, file);
    expect(result.applied).toBe(false);
    expect(writes.map((write) => write.dryRun)).toEqual([true, true]);
  });

  it("skips and lists what was edited since the review", async () => {
    const { backend, writes } = fakeBackend({
      stew: {
        recipeYield: "6 bowls",
        totalTime: 90,
        tags: ["soup"],
        video: "https://youtu.be/lfK15ESkoUU",
      },
      pork: { totalTime: 61, tags: ["pork"] },
    });
    const result = await checkUpApply(backend, file, { apply: true });
    expect(writes).toEqual([]);
    expect(result.totals).toMatchObject({ changed: 0, already: 1, skipped: 7 });
    expect(result.recipes[0].skipped.map(({ where }) => where)).toEqual([
      "yield",
      "prep time",
      "cook time",
      "total time",
      "tags",
      "video",
    ]);
    expect(result.recipes[1].skipped[0].why).toContain("now 61");
  });

  it("does nothing a second time", async () => {
    const { backend, writes } = fakeBackend({
      stew: {
        recipeYield: '<Multiplyable baseNumber="4" /> servings',
        prepTime: 10,
        cookTime: 60,
        totalTime: 70,
        tags: ["main", "beef"],
        pageVideo: true,
      },
      pork: { totalTime: 550, tags: ["main", "pork"] },
    });
    const result = await checkUpApply(backend, file, { apply: true });
    expect(writes).toEqual([]);
    expect(result.totals).toMatchObject({ already: 8, skipped: 0 });
  });

  it("narrows by recipe, by part and past the guesses", async () => {
    const { backend, writes } = fakeBackend(stored());
    await checkUpApply(backend, file, { slugs: ["pork"], only: ["times"] });
    expect(writes).toEqual([
      { slug: "pork", dryRun: true, patch: { totalTime: 550 } },
    ]);
    writes.length = 0;
    await checkUpApply(backend, file, { slugs: ["stew"], skipGuesses: true });
    expect(Object.keys(writes[0].patch).sort()).toEqual([
      "pageVideo",
      "recipeYield",
      "tags",
      "videoUrl",
    ]);
    await expect(
      checkUpApply(backend, file, { slugs: ["nope"] }),
    ).rejects.toThrow("not in the file: nope");
  });

  it("goes on past a missing recipe and a refused one", async () => {
    const { backend } = fakeBackend({ pork: { totalTime: 60, refuses: true } });
    const result = await checkUpApply(backend, file, { apply: true });
    expect(result.recipes.map((row) => row.outcome)).toEqual([
      "missing",
      "failed",
    ]);
    expect(result.totals.values).toBe(0);
  });

  it("refuses a file it can't read whole", () => {
    const one = (change: unknown) => ({
      recipes: [{ slug: "stew", changes: [change] }],
    });
    expect(() => parseCheckUp({})).toThrow("no `recipes` list");
    expect(() =>
      parseCheckUp(one({ field: "name", now: null, proposed: "x" })),
    ).toThrow("names no field");
    expect(() =>
      parseCheckUp(one({ field: "prepTime", now: null, proposed: "10" })),
    ).toThrow("whole minutes");
    expect(() =>
      parseCheckUp(one({ field: "video", now: MP4, proposed: "x" })),
    ).toThrow("only be taken off");
  });
});
