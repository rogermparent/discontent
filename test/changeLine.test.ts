// @vitest-environment node
//
// One line of a recipe changed on its own: the rules (`changeLine`), then the
// write in a real git repository, so a refused change is seen to leave the
// recipe and its history alone.

import { mkdtemp, readJson, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { changeLine, lineWords } from "recipe-website-common/util/changeLine";
import type { LineChange } from "recipe-website-common/util/changeLine";
import type { Recipe } from "recipe-website-common/controller/types";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";

const n = (base: string) => `<Multiplyable baseNumber="${base}" />`;

const SOUP: Recipe = {
  name: "Soup",
  date: 1,
  ingredients: [
    { ingredient: "For the soup:", type: "heading" },
    { ingredient: `${n("2")} tsp salt` },
    { ingredient: `${n("1")} (14 oz) can beans` },
    { ingredient: `${n("3")} tbsp butter` },
    {
      ingredient: `${n("1/2")} cup raspberry jam`,
      fills: [{ name: "jam", words: "raspberry" }],
    },
  ],
  instructions: [
    { text: "Melt the butter with the salt.", uses: ["butter", "salt"] },
    {
      name: "Finish",
      instructions: [
        { text: `Add ${n("2")} cups water and simmer 10 minutes.` },
        { text: "Stir in the beans." },
      ],
    },
  ],
};

const ingredient = (index: number, text: string, was?: string): LineChange => ({
  place: { part: "ingredient", index },
  was: was ?? SOUP.ingredients![index].ingredient,
  text,
});
const done = (change: LineChange, recipe = SOUP) => {
  const answer = changeLine(recipe, change);
  if (!answer.ok) throw new Error(answer.problem);
  return answer;
};

describe("changeLine", () => {
  it("changes one amount, which goes on scaling, and nothing else", () => {
    const { recipe, text } = done(ingredient(1, "1 tsp salt"));
    expect(text).toBe(`${n("1")} tsp salt`);
    expect(recipe.ingredients!.filter((_, i) => i !== 1)).toEqual(
      SOUP.ingredients!.filter((_, i) => i !== 1),
    );
    expect(recipe.instructions).toEqual(SOUP.instructions);
    expect(SOUP.ingredients![1].ingredient).toBe(`${n("2")} tsp salt`);
  });

  it("keeps a number that doesn't scale from scaling", () => {
    expect(done(ingredient(2, "2 (15 oz) cans beans")).text).toBe(
      `${n("2")} (15 oz) cans beans`,
    );
  });

  it("changes a step in a group, its own numbers still scaling", () => {
    const { recipe, text } = done({
      place: { part: "step", entry: 1, step: 0 },
      was: `Add ${n("2")} cups water and simmer 10 minutes.`,
      text: "Add 3 cups water and simmer 15 minutes.\r\nStir.",
    });
    expect(text).toBe(`Add ${n("3")} cups water and simmer 15 minutes.\nStir.`);
    expect(recipe.instructions![0]).toEqual(SOUP.instructions![0]);
    expect(recipe.instructions![1]).toMatchObject({
      name: "Finish",
      instructions: [{ text }, { text: "Stir in the beans." }],
    });
  });

  it("keeps a step's stored uses on the line when its name changes", () => {
    const { recipe, lostSteps } = done(ingredient(3, "3 tbsp olive oil"));
    expect(recipe.instructions![0]).toMatchObject({
      uses: ["olive oil", "salt"],
    });
    expect(lostSteps).toEqual([]);
  });

  it("names the steps whose words still say the old ingredient", () => {
    expect(done(ingredient(2, "1 can lentils")).lostSteps).toEqual([3]);
    expect(done(ingredient(2, "2 cans beans")).lostSteps).toEqual([]);
  });

  it("keeps a fill-in while its words are there, and says when they go", () => {
    const kept = done(ingredient(4, "1 cup raspberry jam"));
    expect(kept.recipe.ingredients![4].fills).toHaveLength(1);
    expect(kept.lostFills).toEqual([]);
    const lost = done(ingredient(4, "1 cup apricot jam"));
    expect(lost.recipe.ingredients![4]).not.toHaveProperty("fills");
    expect(lost.lostFills).toEqual(["jam"]);
    /* And back, exactly. */
    const back = done(
      {
        place: lost.place,
        was: lost.text,
        text: lost.was,
        exact: true,
        fills: lost.wasFills,
      },
      lost.recipe,
    );
    expect(back.recipe).toEqual(SOUP);
  });

  it("undoes to the stored line, one no form would write included", () => {
    const old: Recipe = {
      ...SOUP,
      ingredients: [{ ingredient: "½ onion, or 1" }],
    };
    const first = done(ingredient(0, "1 onion", "½ onion, or 1"), old);
    const back = done(
      { place: first.place, was: first.text, text: first.was, exact: true },
      first.recipe,
    );
    expect(back.recipe).toEqual(old);
  });

  it("follows a line that moved", () => {
    const moved: Recipe = {
      ...SOUP,
      ingredients: [{ ingredient: "1 leek" }, ...SOUP.ingredients!],
    };
    const { recipe, place } = done(ingredient(1, "1 tsp salt"), moved);
    expect(place).toEqual({ part: "ingredient", index: 2 });
    expect(recipe.ingredients![1]).toEqual(SOUP.ingredients![0]);
  });

  it("keeps the line in the prep group it was put in", () => {
    const grouped: Recipe = {
      ...SOUP,
      instructions: [
        {
          text: "Melt the butter with the salt.",
          prep: [{ name: "Pan", uses: ["butter"] }, { name: "Seasoning" }],
        },
      ],
    };
    const { recipe } = done(ingredient(3, "2 tbsp olive oil"), grouped);
    expect(recipe.instructions).toEqual([
      {
        text: "Melt the butter with the salt.",
        prep: [{ name: "Pan", uses: ["olive oil"] }, { name: "Seasoning" }],
      },
    ]);
  });

  it("refuses a line that says something else now, or is in two places", () => {
    const answer = { ok: false, problem: "changed" };
    expect(changeLine(SOUP, ingredient(1, "x", "4 tsp salt"))).toEqual(answer);
    const twice: Recipe = {
      ...SOUP,
      ingredients: [
        { ingredient: "1 leek" },
        { ingredient: "1 cup oil" },
        { ingredient: "salt" },
        { ingredient: "salt" },
      ],
    };
    expect(changeLine(twice, ingredient(0, "x", "salt"))).toEqual(answer);
    /* At its own place it is that one, whatever else says the same. */
    expect(changeLine(twice, ingredient(3, "pepper", "salt")).ok).toBe(true);
  });

  it("never changes a heading, nor makes one", () => {
    expect(changeLine(SOUP, ingredient(0, "For the stew:"))).toEqual({
      ok: false,
      problem: "changed",
    });
    expect(changeLine(SOUP, ingredient(1, "For the stew:"))).toEqual({
      ok: false,
      problem: "heading",
    });
  });

  it("refuses nothing typed, and far too much", () => {
    expect(changeLine(SOUP, ingredient(1, "  \n"))).toMatchObject({
      problem: "empty",
    });
    expect(changeLine(SOUP, ingredient(1, "-"))).toMatchObject({
      problem: "empty",
    });
    expect(changeLine(SOUP, ingredient(1, "a".repeat(501)))).toMatchObject({
      problem: "long",
    });
  });

  it("says when nothing changed", () => {
    expect(done(ingredient(1, "2 tsp salt")).same).toBe(true);
    expect(lineWords(`${n("2")} tsp salt`)).toBe("2 tsp salt");
  });
});

// --- the write ---------------------------------------------------------------

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let signedIn: string | null = null;

vi.mock("recipe-editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("recipe-editor/controller/apiContext", () => ({
  curationContextFor: (email: string) => ({
    contentDirectory,
    author: { name: email, email },
  }),
}));
const { saveLine } =
  await import("../websites/recipe-website/editor/controller/actions/changeLine");

const file = () =>
  join(contentDirectory, "recipes", "data", "soup", "recipe.json");
const commits = async () => (await git.log()).all;

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "change-line-"));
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
  await createRecipe(ctx, {
    name: "Soup",
    slug: "soup",
    ingredients: ["2 tsp salt", "1 leek"],
    instructions: ["Boil the leek.", "Salt it."],
    tags: ["soup"],
  });
  signedIn = "cook@test.local";
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

const less: LineChange = {
  place: { part: "ingredient", index: 0 },
  was: `${n("2")} tsp salt`,
  text: "1 tsp salt",
};

describe("saveLine", () => {
  it("saves the line in a commit of its own, by who changed it", async () => {
    const before = await readJson(file());
    const answer = await saveLine("soup", less);
    expect(answer).toMatchObject({
      ok: true,
      written: { text: `${n("1")} tsp salt`, was: less.was, same: false },
    });
    expect(await readJson(file())).toEqual({
      ...before,
      ingredients: [
        { ingredient: `${n("1")} tsp salt` },
        before.ingredients[1],
      ],
    });
    const [latest] = await commits();
    expect(latest.message).toBe("Change an ingredient: soup");
    expect(latest.author_email).toBe("cook@test.local");
    expect(await git.status()).toMatchObject({ files: [] });
  });

  it("puts the file back as it was on Undo", async () => {
    const before = await readJson(file());
    const answer = await saveLine("soup", less);
    if (!("ok" in answer)) throw new Error(answer.error);
    const { place, text, was } = answer.written;
    await saveLine("soup", { place, was: text, text: was, exact: true });
    expect(await readJson(file())).toEqual(before);
    expect(await commits()).toHaveLength(4);
  });

  it("refuses when the line was changed since, and writes nothing", async () => {
    await updateRecipe(ctx, "soup", { ingredients: ["3 tsp salt", "1 leek"] });
    const before = await readJson(file());
    expect(await saveLine("soup", less)).toEqual({
      error: expect.stringContaining("changed since the page was opened"),
      stale: true,
    });
    expect(await readJson(file())).toEqual(before);
    expect((await commits())[0].message).toBe("Update recipe: soup");
  });

  it("lands two changes made at once, each on its own line", async () => {
    const leek: LineChange = {
      place: { part: "ingredient", index: 1 },
      was: `${n("1")} leek`,
      text: "2 leeks",
    };
    const answers = await Promise.all([
      saveLine("soup", less),
      saveLine("soup", leek),
    ]);
    expect(answers.every((answer) => "ok" in answer)).toBe(true);
    expect(
      (await readJson(file())).ingredients.map(
        (line: { ingredient: string }) => line.ingredient,
      ),
    ).toEqual([`${n("1")} tsp salt`, `${n("2")} leeks`]);
  });

  it("makes no commit for the same words", async () => {
    const count = (await commits()).length;
    expect(
      await saveLine("soup", { ...less, text: "2 tsp salt" }),
    ).toMatchObject({ ok: true, written: { same: true } });
    expect(await commits()).toHaveLength(count);
  });

  it("says why it can't: signed out, gone, or nothing typed", async () => {
    expect(await saveLine("soup", { ...less, text: " " })).toEqual({
      error: "Type something first. To take a line out, use Edit.",
    });
    expect(await saveLine("stew", less)).toMatchObject({ stale: true });
    signedIn = null;
    expect(await saveLine("soup", less)).toEqual({
      error: "Sign in to change a recipe.",
    });
    expect((await commits())[0].message).not.toMatch(/^Change/);
  });

  it("refuses a change shaped wrong", async () => {
    const odd = { ...less, place: { part: "name", index: 0 } };
    expect(await saveLine("soup", odd as never)).toHaveProperty("error");
  });
});
