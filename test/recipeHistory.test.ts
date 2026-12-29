// @vitest-environment node
//
// A recipe's earlier versions and putting one back, over a scratch git
// repository (the session mocked; never real content).

import { mkdtemp, outputFile, readFile, rm, writeFile } from "fs-extra";
import { simpleGit } from "simple-git";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { setRecipeImage } from "../websites/recipe-website/editor/controller/curation/recipeImage";
import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  hasRecipeHistory,
  howSaved,
  putBackRecipe,
  readRecipeHistory,
  readRecipeVersion,
  readVersionPhoto,
} from "../websites/recipe-website/editor/controller/recipeHistory";

let ctx: CurationContext;
let signedIn: string | null = "cook@test.local";

vi.mock("../websites/recipe-website/editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("../websites/recipe-website/editor/controller/apiContext", () => ({
  curationContextFor: () => ctx,
}));

const { putBackVersion } =
  await import("../websites/recipe-website/editor/controller/actions/recipeHistory");

const git = () => simpleGit({ baseDir: ctx.contentDirectory });
const stored = async (slug = "stew") => (await getRecipe(ctx, slug)).recipe;
const rows = async (slug = "stew") => (await readRecipeHistory(ctx, slug)).rows;
const changed = async (slug = "stew") =>
  (await rows(slug)).map((row) => row.changes.map(({ key }) => key));
const lines = (recipe: { ingredients?: { ingredient: string }[] }) =>
  recipe.ingredients?.map(({ ingredient }) => ingredient);

const picture = (name: string, bytes: string) =>
  new File([bytes], name, { type: "image/jpeg" });

beforeEach(async () => {
  const contentDirectory = await mkdtemp(join(tmpdir(), "recipe-history-"));
  const repo = simpleGit({ baseDir: contentDirectory });
  await repo.init();
  await repo.addConfig("user.email", "curator@test.local");
  await repo.addConfig("user.name", "Test Curator");
  await repo.addConfig("commit.gpgsign", "false");
  await writeFile(
    join(contentDirectory, ".gitignore"),
    derivedContentPaths(recipeContentTypes),
  );
  await repo.add(".");
  await repo.commit("Initial commit");
  ctx = {
    contentDirectory,
    author: { name: "Test Curator", email: "curator@test.local" },
  };
  signedIn = "cook@test.local";
  await createRecipe(ctx, {
    name: "Stew",
    slug: "stew",
    description: "Crème first.",
    tags: ["Main dish"],
    ingredients: [{ ingredient: "2 lb beef" }, { ingredient: "1 onion" }],
    instructions: [{ text: "Simmer." }],
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(ctx.contentDirectory, { recursive: true, force: true });
});

describe("the versions of a recipe", () => {
  it("says what each save changed, newest first", async () => {
    await updateRecipe(ctx, "stew", {
      ingredients: [{ ingredient: "3 lb beef" }, { ingredient: "1 onion" }],
      cookTime: 90,
    });
    await updateRecipe(ctx, "stew", { tags: null });

    const [tags, food, first] = await rows();
    expect(tags).toMatchObject({
      current: true,
      changes: [{ key: "tags", before: ["Main dish"], after: [] }],
    });
    expect(food).toMatchObject({
      current: false,
      changes: [
        {
          key: "ingredients",
          before: ["2 lb beef", "1 onion"],
          after: ["3 lb beef", "1 onion"],
        },
        { key: "cookTime", before: ["none"], after: ["1h 30m"] },
      ],
    });
    expect(first).toMatchObject({ how: "Added", changes: [] });
  });

  it("leaves out other recipes' saves, and saves that changed nothing", async () => {
    await createRecipe(ctx, { name: "Soup" });
    await updateRecipe(ctx, "stew", { name: "Stew" });
    const file = join(ctx.contentDirectory, "recipes/data/stew/recipe.json");
    await writeFile(
      file,
      JSON.stringify(JSON.parse(await readFile(file, "utf8"))),
    );
    await git().add(".").commit("Rewrite the file");
    expect(await changed()).toEqual([[]]);
  });

  it("follows the recipe through its renames", async () => {
    await updateRecipe(ctx, "stew", { cookTime: 60 });
    await updateRecipe(ctx, "stew", { slug: "beef-stew" });
    await updateRecipe(ctx, "beef-stew", { slug: "best-stew", cookTime: 70 });
    expect(await changed("best-stew")).toEqual([
      ["cookTime", "slug"],
      ["slug"],
      ["cookTime"],
      [],
    ]);
  });

  it("follows a rename from before former slugs were written down", async () => {
    const data = join(ctx.contentDirectory, "recipes/data");
    await git().raw(["mv", "recipes/data/stew", "recipes/data/old-stew"]);
    await git().commit("Move it by hand");
    await closeCachedEnvironments();
    expect(
      await readFile(join(data, "old-stew/recipe.json"), "utf8"),
    ).toContain("Stew");
    expect(await changed("old-stew")).toEqual([["slug"], []]);
  });

  it("goes on past an overwrite, and stops at another recipe's end", async () => {
    await createRecipe(
      ctx,
      { name: "Stew", slug: "stew", ingredients: ["4 lb lamb"] },
      { overwrite: true },
    );
    const over = await rows();
    expect(over).toHaveLength(2);
    expect(over[0].changes.map(({ key }) => key)).toContain("ingredients");

    await deleteRecipe(ctx, "stew");
    await createRecipe(ctx, { name: "New stew", slug: "stew" });
    expect(await changed()).toEqual([[]]);
  });

  it("never reads the recipe that had the address before it", async () => {
    await updateRecipe(ctx, "stew", { slug: "beef-stew" });
    await createRecipe(
      ctx,
      { name: "Another stew", slug: "stew" },
      { reuseFormerSlug: true },
    );
    expect(await changed("stew")).toEqual([[]]);
    expect(await changed("beef-stew")).toEqual([["slug"], []]);
  });

  it("has none outside a repository", async () => {
    expect(await hasRecipeHistory(ctx, "stew")).toBe(true);
    expect(await hasRecipeHistory(ctx, "nothing")).toBe(false);
    await rm(join(ctx.contentDirectory, ".git"), { recursive: true });
    expect(await hasRecipeHistory(ctx, "stew")).toBe(false);
    expect(await rows()).toEqual([]);
  });

  it("names what made a save", () => {
    expect(howSaved("Update recipe: stew")).toBeUndefined();
    expect(howSaved("Create recipe: stew (local model)")).toBe(
      "Added (local model)",
    );
    expect(howSaved("Re-read tags (12 recipes)")).toBe(
      "Re-read tags (12 recipes)",
    );
    expect(howSaved("Rename term: a → b")).toBe("Rename term: a → b");
  });
});

describe("putting a version back", () => {
  /** The oldest version, as its page reads it. */
  async function oldest(slug = "stew") {
    const { commit } = (await rows(slug)).at(-1)!;
    return readRecipeVersion(ctx, slug, commit);
  }

  it("is a new save, and the version before it can come back too", async () => {
    await updateRecipe(ctx, "stew", {
      ingredients: [{ ingredient: "3 lb beef" }],
      tags: ["Dinner"],
      cookTime: 90,
    });
    const before = await stored();
    const version = await oldest();
    expect(version.parts.map(({ key }) => key)).toEqual([
      "tags",
      "ingredients",
      "cookTime",
    ]);
    await putBackRecipe(ctx, "stew", {
      commit: version.commit,
      base: version.base,
      parts: version.parts.map(({ key }) => key),
    });
    const now = await stored();
    expect(lines(now)).toEqual(["2 lb beef", "1 onion"]);
    expect(now.cookTime).toBeUndefined();
    expect(now.tags).toEqual(["main-dish"]);
    expect(await rows()).toHaveLength(3);
    expect((await rows())[0]).toMatchObject({
      how: "Put back an earlier version",
      current: true,
    });

    const undo = (await rows())[1];
    const undone = await readRecipeVersion(ctx, "stew", undo.commit);
    await putBackRecipe(ctx, "stew", {
      commit: undo.commit,
      base: undone.base,
      parts: undone.parts.map(({ key }) => key),
    });
    expect(await stored()).toEqual(before);
  });

  it("puts back only the parts asked for", async () => {
    await updateRecipe(ctx, "stew", {
      name: "Better stew",
      ingredients: [{ ingredient: "3 lb beef" }],
    });
    const { commit, base } = await oldest();
    await putBackRecipe(ctx, "stew", { commit, base, parts: ["ingredients"] });
    const now = await stored();
    expect(lines(now)).toEqual(["2 lb beef", "1 onion"]);
    expect(now.name).toBe("Better stew");
  });

  it("keeps the address and its old links after a rename", async () => {
    await updateRecipe(ctx, "stew", { slug: "beef-stew", cookTime: 60 });
    const { commit, base, parts } = await oldest("beef-stew");
    expect(parts.map(({ key }) => key)).toEqual(["cookTime"]);
    await putBackRecipe(ctx, "beef-stew", {
      commit,
      base,
      parts: ["cookTime"],
    });
    expect(await stored("beef-stew")).toMatchObject({ formerSlugs: ["stew"] });
  });

  it("puts a replaced or removed photo back, bytes and all", async () => {
    const jpeg = "\xff\xd8 the first photo \x00\x80";
    await setRecipeImage(ctx, "stew", { file: picture("pot.jpg", jpeg) });
    const { commit } = (await rows())[0];
    await setRecipeImage(ctx, "stew", { file: picture("pot.jpg", "second") });
    expect((await changed())[0]).toEqual(["image"]);
    await setRecipeImage(ctx, "stew", { clear: true });

    const version = await readRecipeVersion(ctx, "stew", commit);
    expect(version.photos).toEqual({ then: true });
    const { base } = version;
    await putBackRecipe(ctx, "stew", { commit, base, parts: ["image"] });
    expect((await stored()).image).toBe("pot.jpg");
    const file = join(
      ctx.contentDirectory,
      "uploads/recipe/stew/uploads/pot.jpg",
    );
    expect(await readFile(file, "utf8")).toBe(jpeg);
    const { bytes } = await readVersionPhoto(ctx, "stew", commit);
    expect(bytes.toString("utf8")).toBe(jpeg);
    expect((await git().status()).isClean()).toBe(true);
  });

  it("won't put back a photo the repository only points at", async () => {
    const file = "uploads/recipe/stew/uploads/pot.jpg";
    await setRecipeImage(ctx, "stew", { file: picture("pot.jpg", "one") });
    await outputFile(
      join(ctx.contentDirectory, file),
      "/annex/objects/SHA256E-s3--abc.jpg\n",
    );
    await git().add(".").commit("Annex the photo");
    const { commit } = (await rows())[0];
    await setRecipeImage(ctx, "stew", { clear: true });
    const { parts, base } = await readRecipeVersion(ctx, "stew", commit);
    expect(parts[0].unavailable).toBeTruthy();
    await expect(
      putBackRecipe(ctx, "stew", { commit, base, parts: ["image"] }),
    ).rejects.toThrow(/isn't kept/);
    expect((await stored()).image).toBeUndefined();
  });

  it("never writes over a change made since the page was opened", async () => {
    await updateRecipe(ctx, "stew", { cookTime: 90 });
    const { commit, base } = await oldest();
    await updateRecipe(ctx, "stew", { description: "Changed elsewhere." });
    const input = { slug: "stew", commit, base, parts: ["cookTime"] };
    expect(await putBackVersion(input)).toEqual({ changed: true });
    expect(await stored()).toMatchObject({
      cookTime: 90,
      description: "Changed elsewhere.",
    });

    await updateRecipe(ctx, "stew", { slug: "beef-stew" });
    expect(await putBackVersion(input)).toEqual({
      error: expect.stringContaining("renamed or deleted"),
    });
  });

  it("saves an edit made by hand first, so it can come back", async () => {
    await updateRecipe(ctx, "stew", { cookTime: 90 });
    await setRecipeImage(ctx, "stew", { file: picture("pot.jpg", "saved") });
    /* In the files, and in no save: an editor, a script, a copied photo. */
    const file = join(ctx.contentDirectory, "recipes/data/stew/recipe.json");
    const byHand = {
      ...JSON.parse(await readFile(file, "utf8")),
      description: "Written by hand.",
    };
    await writeFile(file, JSON.stringify(byHand));
    await outputFile(
      join(ctx.contentDirectory, "uploads/recipe/stew/uploads/pot.jpg"),
      "by hand",
    );
    await outputFile(join(ctx.contentDirectory, "notes.txt"), "Not a recipe.");

    const { commit, base, parts } = await oldest();
    await putBackRecipe(ctx, "stew", {
      commit,
      base,
      parts: parts.map(({ key }) => key),
    });
    expect((await stored()).description).toBe("Crème first.");

    const kept = (await rows())[1];
    expect(kept.how).toBe("Changes made outside the editor");
    const version = await readRecipeVersion(ctx, "stew", kept.commit);
    await putBackRecipe(ctx, "stew", {
      commit: kept.commit,
      base: version.base,
      parts: version.parts.map(({ key }) => key),
    });
    expect(await stored()).toEqual(byHand);
    const { bytes } = await readVersionPhoto(ctx, "stew", kept.commit);
    expect(bytes.toString("utf8")).toBe("by hand");
    /* The recipe's own files only: nothing else is swept into its history. */
    expect((await git().status()).not_added).toEqual(["notes.txt"]);
  });

  it("asks for a sign-in, and for a version of this recipe", async () => {
    await updateRecipe(ctx, "stew", { cookTime: 90 });
    await createRecipe(ctx, { name: "Soup" });
    const { commit, base } = await oldest();
    const soup = (await rows("soup"))[0].commit;
    const input = { slug: "stew", commit, base, parts: ["cookTime"] };
    for (const other of [soup, "HEAD", "--all"]) {
      expect(await putBackVersion({ ...input, commit: other })).toHaveProperty(
        "error",
      );
    }
    signedIn = null;
    expect(await putBackVersion(input)).toHaveProperty("error");
    expect((await stored()).cookTime).toBe(90);
    signedIn = "cook@test.local";
    expect(await putBackVersion(input)).toEqual({ ok: true });
  });
});
