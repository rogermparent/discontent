// @vitest-environment node
//
// A recipe edit saved away from home, made by the editor
// (`docs/away-changes.md`): changes to different lines are joined, a line both
// changed is asked about, and one sent twice is made once. On a real git
// repository, so what was written is what was committed.

import { mkdtemp, outputFile, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { contentVersion } from "@discontent/cms/content/contentVersion";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { BASE_VERSION_FIELD } from "@discontent/cms/forms/formState";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { ulid } from "@discontent/cms/util/ulid";
import { CHANGE_ID_FIELD } from "recipe-website-common/controller/formState";
import type { Recipe } from "recipe-website-common/controller/types";
import type { AwayResult, Edit } from "recipe-website-common/util/awayChanges";

import { auth } from "./stub_auth.js";
import { redirects, resetRedirects } from "./stub_navigation.js";
import { saveRecipe } from "../websites/recipe-website/editor/controller/actions";
import { makeAwayChanges } from "../websites/recipe-website/editor/controller/awayChanges";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { renameTerm } from "../websites/recipe-website/editor/controller/curation/terms";

vi.setConfig({ testTimeout: 30_000 });

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;

const id = () => ulid().toLowerCase();
/** Lines exactly as typed: a seat marks the numbers in a bare string. */
const raw = (lines: string[]) => lines.map((ingredient) => ({ ingredient }));
const commits = async () => (await git.log()).total;
const stored = async (slug = "pie") => (await getRecipe(ctx, slug)).recipe;
const lines = async (slug = "pie") =>
  (await stored(slug)).ingredients?.map(({ ingredient }) => ingredient);

async function send(id: string, change: Edit): Promise<AwayResult> {
  const { results } = await makeAwayChanges(ctx, { changes: [{ id, change }] });
  return results[0];
}

/** `base`'s edit form as it posts, with `typed` over it. */
function posted(
  base: Recipe,
  slug: string,
  typed: Record<string, string> = {},
): Edit["form"] {
  const fields: Record<string, string> = {
    name: base.name,
    slug,
    description: base.description ?? "",
    date: new Date(base.date).toISOString().slice(0, -1),
    "prepTime.hours": "",
    "prepTime.minutes": "",
    "source.url": "",
    "drink.glass": "",
  };
  base.ingredients?.forEach(({ ingredient }, i) => {
    fields[`ingredients[${i}].ingredient`] = ingredient;
  });
  base.instructions?.forEach((step, i) => {
    fields[`instructions[${i}].name`] = "";
    fields[`instructions[${i}].text`] = "text" in step ? step.text : "";
  });
  base.tags?.forEach((tag, i) => {
    fields[`tags[${i}]`] = tag;
  });
  return Object.entries({ ...fields, ...typed });
}

const edit = (
  base: Recipe,
  typed: Record<string, string>,
  slug = "pie",
): Edit => ({
  kind: "edit",
  recipe: slug,
  name: base.name,
  base,
  over: contentVersion(base),
  form: posted(base, slug, typed),
  draft: { recipe: {}, slug },
});

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "away-edits-"));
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
    name: "Pie",
    ingredients: raw(["2 cups flour", "3 apples", "1 tsp salt"]),
    instructions: [{ text: "Mix." }, { text: "Bake." }],
    tags: ["Dessert"],
    prepTime: 10,
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  vi.unstubAllEnvs();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("an edit saved away from home", () => {
  it("is saved as the form's own save would be, in one commit", async () => {
    const base = await stored();
    const before = await commits();
    const change = edit(base, {
      "ingredients[2].ingredient": "2 tsp salt",
      description: "Tart.\r\nVery.",
      "prepTime.minutes": "10",
    });
    expect(await send(id(), change)).toEqual({
      id: expect.any(String),
      state: "done",
      said: "Your edit to Pie is saved.",
      href: "/recipe/pie",
    });
    expect(await stored()).toEqual({
      ...base,
      description: "Tart.\nVery.",
      ingredients: [
        { ingredient: "2 cups flour" },
        { ingredient: "3 apples" },
        { ingredient: "2 tsp salt" },
      ],
    });
    expect(await commits()).toBe(before + 1);
    expect((await git.log()).latest?.message).toBe("Update recipe: pie");
    expect((await git.status()).isClean()).toBe(true);
  });

  it("joins what was changed at home on other lines", async () => {
    const base = await stored();
    await updateRecipe(ctx, "pie", {
      ingredients: raw(["2 cups flour", "4 apples", "1 tsp salt"]),
      recipeYield: "8 slices",
    });
    const answer = await send(
      id(),
      edit(base, {
        "ingredients[2].ingredient": "2 tsp salt",
        "instructions[1].text": "Bake until brown.",
        "prepTime.minutes": "10",
      }),
    );
    expect(answer).toMatchObject({
      state: "done",
      said: "Your edit to Pie is saved, with what was changed at home since.",
    });
    const now = await stored();
    expect(await lines()).toEqual(["2 cups flour", "4 apples", "2 tsp salt"]);
    expect(now.recipeYield).toBe("8 slices");
    expect(now.instructions).toEqual([
      { text: "Mix." },
      { text: "Bake until brown." },
    ]);
  });

  it("asks when both changed the same line, and writes nothing", async () => {
    const base = await stored();
    await updateRecipe(ctx, "pie", {
      ingredients: raw(["2 cups flour", "3 apples", "3 tsp salt"]),
    });
    const before = await commits();
    const change = edit(base, {
      "ingredients[2].ingredient": "2 tsp salt",
      description: "Tart.",
    });
    const at = id();
    expect(await send(at, change)).toEqual({
      id: at,
      state: "refused",
      why: "The ingredients changed at home too. Choose which to keep.",
      open: `/recipe/pie/edit?away=${at}`,
    });
    expect(await commits()).toBe(before);
    expect((await stored()).description).toBeUndefined();
    expect(await lines()).toEqual(["2 cups flour", "3 apples", "3 tsp salt"]);
  });

  it("has nothing to do when home says the same already", async () => {
    const base = await stored();
    await updateRecipe(ctx, "pie", { description: "Tart." });
    const before = await commits();
    const answer = await send(
      id(),
      edit(base, { description: "Tart.", "prepTime.minutes": "10" }),
    );
    expect(answer.state).toBe("done");
    expect(await commits()).toBe(before);
  });
});

describe("the answer lost, so it is sent again", () => {
  it("is made once, and undoes nothing changed since", async () => {
    const base = await stored();
    const at = id();
    const change = edit(base, {
      "ingredients[2].ingredient": "2 tsp salt",
      "prepTime.minutes": "10",
    });
    await send(at, change);
    const before = await commits();
    expect(await send(at, change)).toMatchObject({
      state: "done",
      said: "Your edit to Pie is saved.",
      href: "/recipe/pie",
    });
    expect(await commits()).toBe(before);

    /* Put back at home to what it was: an old sending doesn't win. */
    for (const salt of ["1 tsp salt", "5 tsp salt"]) {
      await updateRecipe(ctx, "pie", {
        ingredients: raw(["2 cups flour", "3 apples", salt]),
      });
      expect((await send(at, change)).state).toBe("done");
      expect((await lines())?.at(-1)).toBe(salt);
    }
    /* Even once the recipe is gone. */
    await deleteRecipe(ctx, "pie");
    expect(await send(at, change)).toEqual({
      id: at,
      state: "done",
      said: "Your edit to Pie is saved.",
    });
  });

  it("both sendings at once are one", async () => {
    const base = await stored();
    const at = id();
    const change = edit(base, {
      description: "Tart.",
      "prepTime.minutes": "10",
    });
    const before = await commits();
    const answers = await Promise.all([send(at, change), send(at, change)]);
    expect(answers.map(({ state }) => state)).toEqual(["done", "done"]);
    expect(await commits()).toBe(before + 1);
  });

  it("when it was the form's own Save that landed", async () => {
    const base = await stored();
    const at = id();
    const change = edit(base, {
      "ingredients[2].ingredient": "2 tsp salt",
      "prepTime.minutes": "10",
    });
    const form = new FormData();
    for (const [name, value] of change.form) form.append(name, value);
    form.set(BASE_VERSION_FIELD, change.over);
    form.set(CHANGE_ID_FIELD, at);
    await saveRecipe(base.date, "pie", null, form);
    expect(redirects).toEqual(["/recipe/pie"]);
    expect((await git.log()).latest?.message).toBe("Update recipe: pie");

    await updateRecipe(ctx, "pie", {
      ingredients: raw(["2 cups flour", "3 apples", "1 tsp salt"]),
    });
    const before = await commits();
    expect((await send(at, change)).state).toBe("done");
    expect(await commits()).toBe(before);
    expect((await lines())?.at(-1)).toBe("1 tsp salt");
  });
});

describe("what happened to the recipe since", () => {
  it("a rename is followed, and kept", async () => {
    const base = await stored();
    await updateRecipe(ctx, "pie", { slug: "apple-pie", name: "Apple Pie" });
    const answer = await send(
      id(),
      edit(base, { description: "Tart.", "prepTime.minutes": "10" }),
    );
    expect(answer).toMatchObject({ state: "done", href: "/recipe/apple-pie" });
    expect(await stored("apple-pie")).toMatchObject({
      name: "Apple Pie",
      description: "Tart.",
    });
  });

  it("the edit's own rename is made, or refused when it is taken", async () => {
    const base = await stored();
    await createRecipe(ctx, { name: "Tart" });
    const taken = await send(id(), edit(base, { slug: "tart" }));
    expect(taken).toMatchObject({
      state: "refused",
      why: "Another recipe has the address “tart” by now.",
      open: expect.stringMatching(/^\/recipe\/pie\/edit\?away=/),
    });
    const moved = await send(id(), edit(base, { slug: "Big pie" }));
    expect(moved).toMatchObject({ state: "done", href: "/recipe/big-pie" });
    expect((await stored("big-pie")).formerSlugs).toEqual(["pie"]);
  });

  it("a delete refuses it: the device keeps the words", async () => {
    const base = await stored();
    await deleteRecipe(ctx, "pie");
    const at = id();
    expect(await send(at, edit(base, { description: "Tart." }))).toEqual({
      id: at,
      state: "refused",
      why: "The recipe has been deleted.",
    });
  });

  it("a tag renamed since is no change of the edit's", async () => {
    const base = await stored();
    await renameTerm(ctx, "dessert", { to: "sweets" });
    const answer = await send(
      id(),
      edit(base, { "tags[1]": "Holiday Baking", "prepTime.minutes": "10" }),
    );
    expect(answer.state).toBe("done");
    const { tags } = await stored();
    expect([...(tags ?? [])].sort()).toEqual(["holiday-baking", "sweets"]);
  });

  it("a photo replaced at home is not taken off without asking", async () => {
    const at = join(contentDirectory, "recipes/data/pie/recipe.json");
    const withPhoto = async (image: string) => {
      const recipe = { ...(await stored()), image };
      await outputFile(at, JSON.stringify(recipe));
      await outputFile(
        join(contentDirectory, "recipes/uploads/pie/uploads", image),
        image,
      );
      await git.add(".");
      await git.commit(`Photo ${image}`);
      return recipe;
    };
    const base = await withPhoto("one.jpg");
    await withPhoto("two.jpg");
    const change = edit(base, { clearImage: "on", "prepTime.minutes": "10" });
    expect(await send(id(), change)).toMatchObject({
      state: "refused",
      why: "The photo changed at home too. Choose which to keep.",
    });
    /* Over the photo it was taken off of, it goes. */
    const now = { ...change, base: await stored() };
    expect((await send(id(), now)).state).toBe("done");
    expect((await stored()).image).toBeUndefined();
  });

  it("a form the editor can't take says what is wrong", async () => {
    const base = await stored();
    expect(
      await send(id(), edit(base, { name: "", videoUrl: "not a link" })),
    ).toMatchObject({
      state: "refused",
      why: "It can’t be saved as it is: Name is required. Video link isn't a URL.",
    });
  });
});
