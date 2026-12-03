// @vitest-environment node
//
// 58c: the page's nutrition label through the curation layer's writes — an
// import stores it (and its dry run shows it), an update keeps it, the
// write schemas a client or a model reaches refuse it, and `inspect` shows
// it read-only, never in the draft. The harness is `curation.test.ts`'s: the
// real engine in a tmpdir that is not a git repository, `fetch` stubbed,
// no local model.

import { mkdtemp, readJson, rm } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { Recipe } from "../websites/recipe-website/common/controller/types";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { importAndCreate } from "../websites/recipe-website/editor/controller/curation/importRecipe";
import { inspectUrl } from "../websites/recipe-website/editor/controller/curation/inspect";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";

let contentDirectory: string;
let ctx: CurationContext;
let previousContentDirectory: string | undefined;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "page-nutrition-"));
  ctx = { contentDirectory };
  previousContentDirectory = process.env.CONTENT_DIRECTORY;
  process.env.CONTENT_DIRECTORY = contentDirectory;
  /* No local model: a shell's RECIPE_LLM_URL must not reach a real one. */
  vi.stubEnv("RECIPE_LLM_URL", "");
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await closeCachedEnvironments();
  if (previousContentDirectory === undefined) {
    delete process.env.CONTENT_DIRECTORY;
  } else {
    process.env.CONTENT_DIRECTORY = previousContentDirectory;
  }
  await rm(contentDirectory, { recursive: true, force: true });
});

const PAGE_URL = "https://www.example.com/recipes/naan";

/** Naan with the label Rasa Malaysia's card publishes (the e2e fixture's). */
function naanHtml(nutrition?: Record<string, unknown>): string {
  const recipe = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: "Naan",
    recipeYield: ["8", "8 flatbreads"],
    recipeIngredient: ["3 cups all-purpose flour", "1 cup plain yogurt"],
    recipeInstructions: [{ text: "Mix, rest, griddle." }],
    ...(nutrition ? { nutrition } : {}),
  };
  return [
    "<html><head>",
    `<script type="application/ld+json">${JSON.stringify(recipe)}</script>`,
    "</head><body></body></html>",
  ].join("");
}

const NAAN_NUTRITION = {
  "@type": "NutritionInformation",
  servingSize: "1 piece (70g)",
  calories: "200 calories",
  carbohydrateContent: "27g",
  cholesterolContent: "15mg",
  fiberContent: "1g",
  proteinContent: "5g",
  sodiumContent: "300mg",
  sugarContent: "1g",
  fatContent: "8g",
  saturatedFatContent: "5g",
  transFatContent: "0g",
};

const NAAN_PER_SERVING = {
  kcal: 200,
  fat: 8,
  satFat: 5,
  transFat: 0,
  cholesterol: 15,
  sodium: 300,
  carbs: 27,
  fiber: 1,
  sugars: 1,
  protein: 5,
};

function stubPage(html: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(html, {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    ),
  );
}

function readRecipeFile(slug: string): Promise<Recipe> {
  return readJson(join(contentDirectory, "recipes/data", slug, "recipe.json"));
}

describe("an import keeps the page's own label (58c)", () => {
  it("stores it on the recipe, per serving, with the page's serving size", async () => {
    stubPage(naanHtml(NAAN_NUTRITION));
    const before = Date.now();
    await importAndCreate(ctx, PAGE_URL, { llm: "off" });
    const stored = await readRecipeFile("naan");
    expect(stored.nutrition).toMatchObject({
      source: "page",
      perServing: NAAN_PER_SERVING,
      servingSize: "1 piece (70g)",
    });
    expect(stored.nutrition!.readAt).toBeGreaterThanOrEqual(before);
    expect(stored.nutrition!.readAt).toBeLessThanOrEqual(Date.now());
  });

  it("its dry run shows it and writes nothing", async () => {
    stubPage(naanHtml(NAAN_NUTRITION));
    const result = await importAndCreate(ctx, PAGE_URL, {
      dryRun: true,
      llm: "off",
    });
    if (!("dryRun" in result)) throw new Error("expected a dry run");
    expect(result.recipe.nutrition?.perServing).toEqual(NAAN_PER_SERVING);
    /* 59b: the draft is create-ready, its label's values included — a
     * create checks them against the page (pageLabelWrites.test.ts). */
    expect(result.draft.nutrition?.perServing).toEqual(NAAN_PER_SERVING);
  });

  it("stores none when the page states none", async () => {
    stubPage(naanHtml());
    await importAndCreate(ctx, PAGE_URL, { llm: "off" });
    expect(await readRecipeFile("naan")).not.toHaveProperty("nutrition");
  });

  it("an update keeps it, whatever else changes", async () => {
    stubPage(naanHtml(NAAN_NUTRITION));
    await importAndCreate(ctx, PAGE_URL, { llm: "off" });
    const label = (await readRecipeFile("naan")).nutrition;
    await updateRecipe(ctx, "naan", {
      description: "Soft, blistered flatbread.",
      recipeYield: "10 flatbreads",
      ingredients: ["3 cups bread flour", "1 cup plain yogurt"],
    });
    const after = await readRecipeFile("naan");
    expect(after.description).toBe("Soft, blistered flatbread.");
    expect(after.nutrition).toEqual(label);
    /* A rename too: the label moves with the recipe. */
    await updateRecipe(ctx, "naan", { slug: "garlic-naan" });
    expect((await readRecipeFile("garlic-naan")).nutrition).toEqual(label);
  });

  it("a create or an update by hand (a client, a model) can't make one up (59b)", async () => {
    /* No source page to read it off: refused (pageLabelWrites.test.ts has
     * the rest of 59b's checks). */
    await expect(
      createRecipe(ctx, {
        name: "Made up",
        nutrition: {
          source: "page",
          perServing: { kcal: 100 },
          readAt: 1,
        },
      }),
    ).rejects.toMatchObject({ code: "validation" });
    stubPage(naanHtml(NAAN_NUTRITION));
    await importAndCreate(ctx, PAGE_URL, { llm: "off" });
    await expect(
      updateRecipe(ctx, "naan", { nutrition: null }),
    ).rejects.toMatchObject({ code: "validation" });
    expect((await readRecipeFile("naan")).nutrition?.perServing.kcal).toBe(200);
  });
});

describe("inspect shows the page's label (58c)", () => {
  it("in the mapped recipe, and since 59b its values in the draft", async () => {
    stubPage(naanHtml(NAAN_NUTRITION));
    const result = await inspectUrl(PAGE_URL, { llm: "off" });
    expect(result.recipe?.nutrition?.perServing).toEqual(NAAN_PER_SERVING);
    expect(result.draft?.nutrition).toEqual({
      source: "page",
      perServing: NAAN_PER_SERVING,
      servingSize: "1 piece (70g)",
    });
  });
});
