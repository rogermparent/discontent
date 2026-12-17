// @vitest-environment node
//
// `recipes scaling-apply`: a reviewed list of scale-tag corrections, stored a
// recipe at a time. A fake backend records each update, so "only the named
// lines change", "a line edited since is skipped" and "a dry run writes
// nothing" are counted rather than assumed.

import { describe, expect, it } from "vitest";

import {
  parseCorrections,
  scalingApply,
} from "../websites/recipe-website/editor/cli/commands/scalingApply";
import type { CuratorBackend } from "../websites/recipe-website/editor/cli/backend/types";

const tag = (n: string) => `<Multiplyable baseNumber="${n}" />`;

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
      writes.push({ slug, patch, dryRun });
      return { slug, date: 0, path: "", url: "" };
    },
  } as unknown as CuratorBackend;
  return { backend, writes };
}

const soup = () => ({
  name: "Soup",
  recipeYield: "4 servings",
  ingredients: [
    { ingredient: "Ingredients", type: "heading" },
    { ingredient: `${tag("2")} inch ginger` },
    { ingredient: `${tag("1")} onion` },
    { ingredient: `${tag("3")} cups stock` },
  ],
  instructions: [
    { text: `Cut into ${tag("2")} inch pieces.` },
    {
      name: "Bagels",
      recipeYield: "8 bagels",
      instructions: [{ text: "Shape." }],
    },
  ],
});

const file = parseCorrections({
  recipes: [
    {
      slug: "soup",
      changes: [
        {
          field: "ingredients",
          index: 1,
          now: `${tag("2")} inch ginger`,
          proposed: "2 inch ginger",
        },
        {
          field: "recipeYield",
          now: "4 servings",
          proposed: `${tag("4")} servings`,
        },
        {
          field: "instructions",
          index: 1,
          sub: "step group yield",
          now: "8 bagels",
          proposed: `${tag("8")} bagels`,
        },
      ],
    },
  ],
});

describe("scaling-apply", () => {
  it("replaces only the named lines and sends the rest back as stored", async () => {
    const { backend, writes } = fakeBackend({ soup: soup() });
    const result = await scalingApply(backend, file, { apply: true });
    expect(result.totals).toMatchObject({ changed: 1, lines: 3, skipped: 0 });
    expect(writes).toHaveLength(1);
    const { patch, dryRun } = writes[0];
    expect(dryRun).toBe(false);
    expect(Object.keys(patch).sort()).toEqual([
      "ingredients",
      "instructions",
      "recipeYield",
    ]);
    const expected = soup();
    expected.ingredients[1].ingredient = "2 inch ginger";
    expected.instructions[1].recipeYield = `${tag("8")} bagels`;
    expect(patch.ingredients).toEqual(expected.ingredients);
    expect(patch.instructions).toEqual(expected.instructions);
    expect(patch.recipeYield).toBe(`${tag("4")} servings`);
  });

  it("keeps a line's fill-ins as stored (65k2 review)", async () => {
    const filled = soup();
    (filled.ingredients[1] as Record<string, unknown>).fills = [
      { name: "root", words: "ginger" },
    ];
    (filled.ingredients[2] as Record<string, unknown>).fills = [
      { name: "allium", words: "onion" },
    ];
    const { backend, writes } = fakeBackend({ soup: filled });
    await scalingApply(backend, file, { apply: true });
    const sent = writes[0].patch.ingredients as Record<string, unknown>[];
    expect(sent[1]).toEqual({
      ingredient: "2 inch ginger",
      fills: [{ name: "root", words: "ginger" }],
    });
    expect(sent[2].fills).toEqual([{ name: "allium", words: "onion" }]);
  });

  it("is a dry run unless asked to apply", async () => {
    const { backend, writes } = fakeBackend({ soup: soup() });
    const result = await scalingApply(backend, file);
    expect(result.applied).toBe(false);
    expect(writes.map((write) => write.dryRun)).toEqual([true]);
  });

  it("skips a line edited since the review and leaves it out of the write", async () => {
    const edited = soup();
    edited.ingredients[1].ingredient = "a thumb of ginger";
    const { backend, writes } = fakeBackend({ soup: edited });
    const result = await scalingApply(backend, file, { apply: true });
    expect(result.recipes[0].skipped).toEqual([
      {
        where: "ingredient 2",
        why: 'edited since the review: now "a thumb of ginger"',
      },
    ]);
    expect(result.totals.lines).toBe(2);
    expect(
      (writes[0].patch.ingredients as { ingredient: string }[])[1].ingredient,
    ).toBe("a thumb of ginger");
  });

  it("writes nothing for a recipe already as proposed", async () => {
    const done = soup();
    done.ingredients[1].ingredient = "2 inch ginger";
    done.recipeYield = `${tag("4")} servings`;
    done.instructions[1].recipeYield = `${tag("8")} bagels`;
    const { backend, writes } = fakeBackend({ soup: done });
    const result = await scalingApply(backend, file, { apply: true });
    expect(result.totals).toMatchObject({ changed: 0, already: 3 });
    expect(writes).toHaveLength(0);
  });

  it("reports a recipe that is gone and a write that fails, and goes on", async () => {
    const { backend } = fakeBackend({});
    const result = await scalingApply(backend, file, { apply: true });
    expect(result.recipes[0].outcome).toBe("missing");
    const failing = {
      ...fakeBackend({ soup: soup() }).backend,
      updateRecipe: async () => {
        throw new Error("validation");
      },
    } as unknown as CuratorBackend;
    const failed = await scalingApply(failing, file, { apply: true });
    expect(failed.totals.failed).toBe(1);
    expect(failed.recipes[0].error).toBe("validation");
  });

  it("refuses a file it can't read whole", () => {
    expect(() => parseCorrections({})).toThrow(/no `recipes` list/);
    expect(() =>
      parseCorrections({
        recipes: [
          {
            slug: "a",
            changes: [
              { field: "instructions", index: 0, now: "", proposed: "" },
            ],
          },
        ],
      }),
    ).toThrow(/step group's yield/);
    expect(() =>
      parseCorrections({
        recipes: [
          { slug: "a", changes: [] },
          { slug: "a", changes: [] },
        ],
      }),
    ).toThrow(/listed twice/);
  });
});
