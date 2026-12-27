// @vitest-environment node
//
// A recipe may carry details the editor has no field for: an older import's
// `author`, `keywords`, `category` and `cuisine`, and a calorie note in
// `nutrition` that is no page's label. Every way of saving the recipe keeps
// them as they are. On a real git repository.

import { mkdtemp, readJson, rm, writeFile, writeJson } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { ulid } from "@discontent/cms/util/ulid";
import { SAVE_AS_FIELD } from "recipe-website-common/controller/formState";
import type { Recipe } from "recipe-website-common/controller/types";

import { auth } from "./stub_auth.js";
import { resetRedirects } from "./stub_navigation.js";
import {
  overwriteRecipe,
  saveRecipe,
} from "../websites/recipe-website/editor/controller/actions";
import { makeAwayChanges } from "../websites/recipe-website/editor/controller/awayChanges";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import { writeLineChange } from "../websites/recipe-website/editor/controller/curation/changeLine";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  putBackRecipe,
  readRecipeHistory,
  readRecipeVersion,
} from "../websites/recipe-website/editor/controller/recipeHistory";
import { mergeBoth } from "../websites/recipe-website/editor/controller/sync/conflictMerge";

vi.setConfig({ testTimeout: 30_000 });

/** What the editor has no field for, as the older recipes have it. */
const DETAILS = {
  author: [{ name: "Ada Baker" }],
  keywords: ["cake for a crowd", "coffee"],
  category: ["Dessert", "Cake"],
  cuisine: ["American"],
  nutrition: { calories: "270 calories" },
};
const LABEL = {
  source: "page" as const,
  perServing: { kcal: 300 },
  readAt: 1_790_000_000_000,
};
const SOURCE = { url: "https://example.com/cake", name: "Example" };

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;

const file = (slug: string) =>
  join(contentDirectory, "recipes/data", slug, "recipe.json");
const stored = (slug = "cake"): Promise<Recipe> => readJson(file(slug));
const cake = () => getRecipe(ctx, "cake").then(({ recipe }) => recipe);

/** The edit form as opened on `recipe` posts it, with `typed` over it. */
function posted(
  recipe: Recipe,
  typed: Record<string, string> = {},
  slug = "cake",
) {
  const fields: Record<string, string> = {
    name: recipe.name,
    slug,
    date: new Date(recipe.date).toISOString().slice(0, -1),
    "source.url": recipe.source?.url ?? "",
    /* The form's hidden label: whatever is stored, as it is. */
    ...(recipe.nutrition
      ? { nutrition: JSON.stringify(recipe.nutrition) }
      : {}),
  };
  recipe.ingredients?.forEach(({ ingredient }, i) => {
    fields[`ingredients[${i}].ingredient`] = ingredient;
  });
  return Object.entries({ ...fields, ...typed });
}

async function save(
  recipe: Recipe,
  typed: Record<string, string>,
  extra: Record<string, string> = {},
) {
  const form = new FormData();
  form.set(BASE_VERSION_FIELD, contentVersion(recipe));
  for (const [key, value] of posted(recipe, typed)) form.set(key, value);
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  const state = await saveRecipe(recipe.date, "cake", null, form);
  expect(state?.message).toMatch(/successful/);
}

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "kept-details-"));
  git = simpleGit({ baseDir: contentDirectory });
  await git.init();
  await git.addConfig("user.email", "curator@test.local");
  await git.addConfig("user.name", "Test Curator");
  await git.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await git.add(".");
  await git.commit("Initial commit");
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
  };
  vi.stubEnv("CONTENT_DIRECTORY", contentDirectory);
  auth.mockReset();
  auth.mockResolvedValue({ user: { email: "curator@test.local" } });
  resetRedirects();
  await createRecipe(ctx, {
    name: "Cake",
    date: 1_719_670_017_379,
    ingredients: [{ ingredient: "2 cups flour" }, { ingredient: "2 eggs" }],
  });
  await writeJson(file("cake"), { ...(await stored()), ...DETAILS });
  await git.add(".");
  await git.commit("An older import's details");
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("details the editor has no field for stay as they are", () => {
  it("through the edit form's Save", async () => {
    const before = await cake();
    await save(before, { description: "Good with coffee." });
    expect(await stored()).toEqual({
      ...before,
      description: "Good with coffee.",
    });
  });

  it("through the form when a source is added", async () => {
    await save(await cake(), { "source.url": SOURCE.url });
    expect(await stored()).toMatchObject({
      source: { url: SOURCE.url },
      ...DETAILS,
    });
  });

  it("and what the form does know can still be emptied", async () => {
    await updateRecipe(ctx, "cake", { description: "Old.", recipeYield: "8" });
    const before = await cake();
    await save(before, { "ingredients[1].ingredient": "" });
    const now = await stored();
    expect(now.description).toBeUndefined();
    expect(now.recipeYield).toBeUndefined();
    expect(now.ingredients).toEqual([{ ingredient: "2 cups flour" }]);
    expect(now).toMatchObject(DETAILS);
  });

  it("through a rename in the form, and one over another recipe", async () => {
    await save(await cake(), { slug: "coffee-cake" });
    expect(await stored("coffee-cake")).toMatchObject({
      ...DETAILS,
      formerSlugs: ["cake"],
    });

    await createRecipe(ctx, { name: "Party cake" });
    const form = new FormData();
    const recipe = (await getRecipe(ctx, "coffee-cake")).recipe;
    for (const [key, value] of posted(recipe, { slug: "party-cake" })) {
      form.set(key, value);
    }
    form.set(SAVE_AS_FIELD, "overwrite");
    await saveRecipe(recipe.date, "coffee-cake", null, form);
    expect(await stored("party-cake")).toMatchObject({
      name: "Cake",
      ...DETAILS,
    });
  });

  it("through a form that joined a change made since it was opened", async () => {
    const opened = await cake();
    await updateRecipe(ctx, "cake", { recipeYield: "10 slices" });
    /* What the form's own merge posts: both changes, over the newer one. */
    await save(await cake(), {
      recipeYield: "10 slices",
      description: opened.description ?? "Mine.",
    });
    expect(await stored()).toMatchObject({
      recipeYield: "10 slices",
      description: "Mine.",
      ...DETAILS,
    });
  });

  it("through an edit made offline and sent later", async () => {
    const base = await cake();
    await updateRecipe(ctx, "cake", { recipeYield: "10 slices" });
    const { results } = await makeAwayChanges(ctx, {
      changes: [
        {
          id: ulid().toLowerCase(),
          change: {
            kind: "edit",
            recipe: "cake",
            name: base.name,
            base,
            over: contentVersion(base),
            form: posted(base, {
              slug: "coffee-cake",
              "source.url": SOURCE.url,
            }),
            draft: { recipe: {}, slug: "cake" },
          },
        },
      ],
    });
    expect(results[0]).toMatchObject({ state: "done" });
    expect(await stored("coffee-cake")).toMatchObject({
      recipeYield: "10 slices",
      source: { url: SOURCE.url },
      ...DETAILS,
    });
  });

  it("through the command line's and the API's update, and one line changed", async () => {
    await updateRecipe(ctx, "cake", {
      slug: "coffee-cake",
      source: SOURCE,
      cookTime: 30,
    });
    await writeLineChange(ctx, "coffee-cake", {
      place: { part: "ingredient", index: 1 },
      was: "2 eggs",
      text: "3 eggs",
    });
    const now = await stored("coffee-cake");
    expect(now.ingredients?.[1]).toEqual({ ingredient: "3 eggs" });
    expect(now).toMatchObject({ ...DETAILS, cookTime: 30 });
  });

  it("when an earlier version comes back, and when it brings them back", async () => {
    const [first] = (await readRecipeHistory(ctx, "cake")).rows;
    await updateRecipe(ctx, "cake", { description: "New." });
    await putBackRecipe(ctx, "cake", {
      commit: first.commit,
      parts: ["description"],
      base: (await readRecipeVersion(ctx, "cake", first.commit)).base,
    });
    expect((await stored()).description).toBeUndefined();
    expect(await stored()).toMatchObject(DETAILS);

    /* Lost by a save from before this: the older version still has them. */
    const { name, date, ingredients } = await stored();
    await writeJson(file("cake"), { name, date, ingredients });
    await git.add(".");
    await git.commit("Update recipe: cake");
    const then = await readRecipeVersion(ctx, "cake", first.commit);
    expect(then.parts.map(({ key, after }) => [key, after] as const)).toEqual([
      ["source", ['nutrition: {"calories":"270 calories"}']],
      ["other", expect.arrayContaining(['cuisine: ["American"]'])],
    ]);
    await putBackRecipe(ctx, "cake", {
      commit: first.commit,
      parts: ["source", "other"],
      base: then.base,
    });
    expect(await stored()).toMatchObject(DETAILS);
  });

  it("through an import saved over the recipe", async () => {
    await createRecipe(
      ctx,
      { name: "Cake", slug: "cake", source: SOURCE, ingredients: ["1 egg"] },
      { overwrite: true },
    );
    const now = await stored();
    expect(now.source).toEqual(SOURCE);
    expect(now).toMatchObject(DETAILS);

    /* A real label takes the calorie note's place: there is one field. */
    await createRecipe(
      ctx,
      { name: "Cake", slug: "cake", source: SOURCE },
      { overwrite: true, pageNutrition: LABEL },
    );
    expect(await stored()).toMatchObject({ ...DETAILS, nutrition: LABEL });
    expect((await stored()).ingredients).toBeUndefined();
  });

  it("through the new-recipe form's Overwrite", async () => {
    const form = new FormData();
    form.set("name", "Cake");
    form.set("slug", "cake");
    form.set("description", "Imported again.");
    const state = await overwriteRecipe(null, form);
    expect(state.message).toMatch(/successful/);
    const now = await stored();
    expect(now.ingredients).toBeUndefined();
    expect(now).toMatchObject({ ...DETAILS, description: "Imported again." });
  });

  it("when two copies of the recipe are joined", async () => {
    const base = await stored();
    const joined = mergeBoth(
      JSON.stringify(base),
      JSON.stringify({ ...base, cookTime: 30 }),
      JSON.stringify({ ...base, description: "Theirs." }),
      {},
    );
    expect(joined).toEqual({ ...base, cookTime: 30, description: "Theirs." });
  });

  it("and a new recipe is given none", async () => {
    await createRecipe(ctx, { name: "Pie" });
    expect(Object.keys(await stored("pie")).sort()).toEqual(["date", "name"]);
  });
});
