// @vitest-environment node
/**
 * "Read everything" (`docs/read-everything.md`): one read of every part on
 * stand-in models and a stand-in page, a part that fails beside the others,
 * and the review laid over what the form holds when it is looked at. Never a
 * real model; nothing is fetched.
 */
import { mkdtemp, rm, mkdir } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import type {
  Ingredient,
  InstructionEntry,
} from "recipe-website-common/controller/types";
import { createIngredient } from "recipe-website-common/util/parseIngredients";
import type { EditValues } from "recipe-website-common/util/editRequest";
import {
  checkUsesAnswer,
  usesOutline,
} from "recipe-website-common/util/usesSuggestions";
import { resolveStepUses } from "recipe-website-common/util/stepIngredients";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  readAll,
  type ReadAllDraft,
  type ReadAllResult,
  type ReadAllSeams,
} from "../websites/recipe-website/editor/controller/readAll";
import { reviewReadAll } from "../websites/recipe-website/editor/controller/curation/readAllReview";

const lines = (...texts: string[]): Ingredient[] =>
  texts.map((text) => createIngredient(text));
const steps = (...texts: string[]): InstructionEntry[] =>
  texts.map((text) => ({ text }));

const STEP_1 = "In a large bowl, whisk the flour, baking soda and salt.";
const STEP_2 = "In a blender, blend the milk and eggs until smooth.";
const STEP_3 = "Stir it all together and bake 30 minutes.";

const DRAFT: ReadAllDraft = {
  url: "https://example.com/loaf",
  name: "Plain Loaf",
  description: "",
  ingredients: lines(
    "2 cups all-purpose flour",
    "1 tsp baking soda",
    "1/2 tsp salt",
    "1 cup milk",
    "2 large eggs",
  ),
  instructions: steps(STEP_1, STEP_2, STEP_3),
  prepTime: 0,
  cookTime: 0,
  totalTime: 0,
  tags: [],
  notes: [],
};

const formOf = (over: Partial<EditValues> = {}) => ({
  values: {
    name: DRAFT.name!,
    description: "",
    recipeYield: "",
    tags: [],
    ingredients: DRAFT.ingredients,
    instructions: DRAFT.instructions,
    prepTime: 0,
    cookTime: 0,
    totalTime: 0,
    drink: { method: "", glass: "", ice: "", garnish: "" },
    source: { name: "", author: "", url: DRAFT.url!, license: "" },
    notes: [],
    ...over,
  } as unknown as EditValues,
  hasImage: false,
  hasVideo: false,
});

/** Stand-ins for the page and for every model call. */
function seams(over: Partial<ReadAllSeams> = {}): ReadAllSeams {
  return {
    importFromUrl: vi.fn(async () => ({
      recipe: {
        name: "Loaf",
        description: "A plain loaf.",
        prepTime: 10,
        imageImportUrl: "https://example.com/loaf.jpg",
      },
      warnings: [],
    })) as never,
    estimateTimes: vi.fn(async (_recipe, { want }) => ({
      estimate: {
        values: { cookTime: 30, totalTime: 40, recipeYield: "1 loaf" },
        fields: want,
        basis: "30 min bake",
        model: "stand-in",
      },
      warnings: [],
    })) as never,
    inferGroups: vi.fn(async () => ({ warnings: [] })) as never,
    suggestUses: vi.fn(async (recipe) => {
      const outline = usesOutline(recipe.ingredients, recipe.instructions);
      const checked = checkUsesAnswer(
        {
          steps: [
            {
              step: 1,
              lines: [1, 2, 3],
              groups: [
                { name: "Dry mix", vessel: "large bowl", lines: [1, 2, 3] },
              ],
            },
            {
              step: 2,
              lines: [4, 5],
              groups: [{ name: "Wet mix", vessel: "blender", lines: [4, 5] }],
            },
            { step: 3, lines: [] },
          ],
        },
        outline,
        recipe.ingredients,
        recipe.instructions,
      );
      if ("problem" in checked) throw new Error(checked.problem);
      return { answers: checked.answers, model: "stand-in", warnings: [] };
    }) as never,
    askGrams: vi.fn(async (asked) => ({
      answers: asked.map(({ line }: { line: number }) => ({
        line,
        grams: 6,
        why: "a teaspoon",
      })),
      model: "stand-in",
      warnings: [],
    })) as never,
    askNutrition: vi.fn(async () => ({
      answers: [],
      model: "stand-in",
      warnings: [],
    })) as never,
    ...over,
  };
}

let contentDirectory: string;
let ctx: CurationContext;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "read-everything-"));
  await mkdir(join(contentDirectory, "taxonomies/tag/data"), {
    recursive: true,
  });
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  vi.stubEnv("RECIPE_LLM_URL", "http://127.0.0.1:9");
  vi.stubEnv("RECIPE_LLM_MODEL", "stand-in");
  ctx = {
    contentDirectory,
    email: "curator@test.local",
  } as unknown as CurationContext;
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await closeCachedEnvironments?.();
  await rm(contentDirectory, { recursive: true, force: true });
});

const ids = (result: ReadAllResult, form = formOf()) =>
  reviewReadAll(result, form).parts.map(({ id }) => id);

describe("readAll", () => {
  it("covers every part in one read, and accepting all lays them in", async () => {
    const result = await readAll(ctx, DRAFT, { slug: "loaf", seams: seams() });
    expect(result.slug).toBe("loaf");
    expect(ids(result)).toEqual(
      expect.arrayContaining([
        "page-description",
        "page-image",
        "page-times",
        "guess-times",
        "guess-yield",
        "grams-bank",
        "prep",
      ]),
    );
    const review = reviewReadAll(result, formOf());
    expect(review.parts.every(({ taken }) => taken)).toBe(true);
    expect(review.values.description).toBe("A plain loaf.");
    expect(review.values.prepTime).toBe(10);
    expect(review.values.cookTime).toBe(30);
    expect(review.values.recipeYield).toBe("1 loaf");
    expect(review.imports.imageImportUrl).toBe("https://example.com/loaf.jpg");
    /* The guesses are said to be guesses. */
    const from = Object.fromEntries(
      review.parts.map(({ id, from }) => [id, from]),
    );
    expect(from).toMatchObject({
      "page-description": "page",
      "guess-times": "guess",
      "grams-bank": "worked-out",
      prep: "guess",
    });
  });

  it("a part that fails leaves the others", async () => {
    const result = await readAll(ctx, DRAFT, {
      seams: seams({
        importFromUrl: vi.fn(async () => {
          throw new Error("example.com answered 403");
        }) as never,
        suggestUses: vi.fn(async () => {
          throw new Error("no answer in time");
        }) as never,
      }),
    });
    const review = reviewReadAll(result, formOf());
    expect(review.failed.map(({ title }) => title)).toEqual([
      "The page",
      "What each step uses, and prep groups",
    ]);
    expect(review.failed[0].said).toContain("403");
    expect(review.parts.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["guess-times", "grams-bank"]),
    );
  });

  it("a cancel ends the whole read", async () => {
    const stop = new AbortController();
    await expect(
      readAll(
        ctx,
        DRAFT,
        {
          seams: seams({
            importFromUrl: vi.fn(async () => {
              stop.abort();
              throw new Error("aborted");
            }) as never,
          }),
        },
        { signal: stop.signal } as never,
      ),
    ).rejects.toThrow("aborted");
  });

  it("does not fetch the page an import has just read", async () => {
    const stand = seams();
    await readAll(ctx, { ...DRAFT, pageRead: true }, { seams: stand });
    expect(stand.importFromUrl).not.toHaveBeenCalled();
  });
});

describe("the review", () => {
  it("never writes over what was typed while it read", async () => {
    const result = await readAll(ctx, DRAFT, { seams: seams() });
    const typed = formOf({
      description: "Mine.",
      cookTime: 55,
      ingredients: [
        { ingredient: "3 cups all-purpose flour" },
        ...DRAFT.ingredients.slice(1),
      ],
    });
    const { values, parts } = reviewReadAll(result, typed);
    expect(values.description).toBe("Mine.");
    expect(values.cookTime).toBe(55);
    expect(values.ingredients[0].ingredient).toBe("3 cups all-purpose flour");
    /* The page's own words are offered, and left out. */
    expect(parts.find(({ id }) => id === "other-description")).toMatchObject({
      taken: false,
      replaces: true,
    });
  });

  it("leaves out just the part that is unticked", async () => {
    const result = await readAll(ctx, DRAFT, { seams: seams() });
    const { values, changed } = reviewReadAll(result, formOf(), {
      "grams-bank": false,
      "grams-model": false,
      "guess-times": false,
    });
    expect(values.ingredients).toEqual(DRAFT.ingredients);
    expect(values.cookTime).toBe(0);
    expect(values.description).toBe("A plain loaf.");
    expect(changed).not.toContain("ingredients");
  });

  it("puts every prep group in with one tick, on its step's own lines", async () => {
    const result = await readAll(ctx, DRAFT, { seams: seams() });
    const review = reviewReadAll(result, formOf());
    const part = review.parts.find(({ id }) => id === "prep")!;
    expect(part.title).toBe("Prep groups");
    expect(
      part.changes?.map(({ label, after }) => `${label}: ${after}`),
    ).toEqual([
      expect.stringMatching(/^Step 1: Dry mix \(large bowl\): .*flour.*salt/),
      expect.stringMatching(/^Step 2: Wet mix \(blender\): .*milk.*egg/),
    ]);
    const [first, second, third] = review.values.instructions as {
      prep?: unknown;
    }[];
    expect(first.prep).toEqual([{ name: "Dry mix", note: "large bowl" }]);
    expect(second.prep).toEqual([{ name: "Wet mix", note: "blender" }]);
    expect(third.prep).toBeUndefined();
    /* Beside new grams, the steps still bring in the same lines. */
    const { ingredients, instructions } = review.values;
    expect(ingredients[0].ingredient).toMatch(/ g\b|g\)/);
    expect(resolveStepUses(ingredients, instructions).lines).toEqual([
      [[0, 1, 2]],
      [[3, 4]],
      [[]],
    ]);
    const without = reviewReadAll(result, formOf(), { prep: false });
    expect(
      (without.values.instructions as { prep?: unknown }[]).some(
        ({ prep }) => prep,
      ),
    ).toBe(false);
  });

  it("gives no groups to a step that has its own", async () => {
    const result = await readAll(ctx, DRAFT, { seams: seams() });
    const mine = formOf({
      instructions: [
        { text: STEP_1, prep: [{ name: "Flour things" }] },
        { text: STEP_2 },
        { text: STEP_3 },
      ],
    });
    const { values } = reviewReadAll(result, mine);
    expect(values.instructions[0]).toMatchObject({
      prep: [{ name: "Flour things" }],
    });
    expect(values.instructions[1]).toMatchObject({
      prep: [{ name: "Wet mix", note: "blender" }],
    });
  });

  it("gives no groups to a step whose list was left out and shows others", async () => {
    /* "it all" names no line: the answer's list for step 3 is the only word. */
    const result = await readAll(ctx, DRAFT, { seams: seams() });
    const answers = result.uses.answers!;
    answers[2] = {
      ...answers[2],
      lines: [3, 4],
      uses: answers[1].uses,
      prep: [{ name: "Wet mix" }],
    };
    expect(ids(result)).toContain("uses");
    const { values } = reviewReadAll(result, formOf(), { uses: false });
    expect(values.instructions[2]).toEqual({ text: STEP_3 });
    const all = reviewReadAll(result, formOf());
    expect(all.values.instructions[2]).toMatchObject({
      prep: [{ name: "Wet mix" }],
    });
  });

  it("says nothing of a recipe that has it all", async () => {
    const result = await readAll(ctx, DRAFT, { seams: seams() });
    const done = reviewReadAll(result, formOf());
    const again = reviewReadAll(result, {
      values: done.values,
      hasImage: true,
      hasVideo: false,
    });
    expect(again.parts).toEqual([]);
    expect(again.changed).toEqual([]);
  });
});
