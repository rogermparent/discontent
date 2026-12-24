// @vitest-environment node
//
// 71d: "Re-read tags" on the recipe page and `/search`'s selection — the
// dialog's rules, and the two server actions over a scratch git repository
// (the session mocked; no model, never real content).

import { mkdtemp, rm, writeFile } from "fs-extra";
import { simpleGit } from "simple-git";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";
import {
  changeCount,
  changeKey,
  pickedChanges,
  previewSummary,
  savedSummary,
  startingTicks,
  type RereadPreview,
} from "recipe-website-common/util/rereadTags";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import {
  createRecipe,
  deleteRecipe,
  getRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { deleteTerm } from "../websites/recipe-website/editor/controller/curation/terms";

let ctx: CurationContext;
let signedIn: string | null = "cook@test.local";

vi.mock("../websites/recipe-website/editor/controller/actions/shared", () => ({
  authenticateUser: async () => signedIn,
}));
vi.mock("../websites/recipe-website/editor/controller/apiContext", () => ({
  curationContextFor: () => ctx,
}));

const { previewTagReread, saveTagReread } =
  await import("../websites/recipe-website/editor/controller/actions/rereadTags");

const git = () => simpleGit({ baseDir: ctx.contentDirectory });
const commits = async () => (await git().log()).all.map((one) => one.message);
const tagsOf = async (slug: string) =>
  (await getRecipe(ctx, slug)).recipe.tags ?? [];

/** The preview of `slugs`, which must not be an error. */
async function read(slugs: string[]): Promise<RereadPreview> {
  const answer = await previewTagReread(slugs);
  if ("error" in answer) throw new Error(answer.error);
  return answer;
}

beforeEach(async () => {
  const contentDirectory = await mkdtemp(join(tmpdir(), "reread-tags-"));
  /* A repository: outside one, `withWriteLock` takes no lock at all. */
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
  /* Slow, yet tagged quick; and `beans` with none in it. */
  await createRecipe(ctx, {
    name: "Slow Stew",
    tags: ["main", "quick", "beans", "vegetarian"],
    totalTime: 120,
    ingredients: [{ ingredient: "2 lb beef chuck" }],
  });
  /* Quick, and not tagged so. */
  await createRecipe(ctx, {
    name: "Tomato Salad",
    tags: ["salad", "vegetarian"],
    totalTime: 10,
    ingredients: [{ ingredient: "4 tomatoes" }],
  });
  /* Reads as it is tagged. */
  await createRecipe(ctx, {
    name: "Plain Cake",
    tags: ["dessert"],
    totalTime: 60,
    ingredients: [{ ingredient: "2 cups flour" }],
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(ctx.contentDirectory, { recursive: true, force: true });
});

describe("71d the dialog's rules", () => {
  const rows = [
    {
      slug: "stew",
      name: "Stew",
      add: [],
      doubts: [{ tag: "quick", why: "its time is 2 h" }],
    },
    {
      slug: "salad",
      name: "Salad",
      add: [{ tag: "quick", why: "its time is 10 min" }],
      doubts: [],
    },
  ];

  it("ticks what to add, never what to take off", () => {
    const ticks = startingTicks(rows);
    expect([...ticks]).toEqual([changeKey("salad", "add", "quick")]);
    expect(pickedChanges(rows, ticks)).toEqual([
      { slug: "salad", add: ["quick"], remove: [] },
    ]);
    ticks.add(changeKey("stew", "remove", "quick"));
    const picks = pickedChanges(rows, ticks);
    expect(picks).toEqual([
      { slug: "stew", add: [], remove: ["quick"] },
      { slug: "salad", add: ["quick"], remove: [] },
    ]);
    expect(changeCount(picks)).toBe(2);
    expect(pickedChanges(rows, new Set())).toEqual([]);
  });

  it("says what a read found", () => {
    const none = { recipes: [], unread: [] };
    expect(previewSummary({ read: 1, ...none })).toBe("Nothing to change.");
    expect(previewSummary({ read: 4, ...none })).toBe(
      "Nothing to change in 4 recipes.",
    );
    expect(previewSummary({ read: 12, recipes: rows, unread: [] })).toBe(
      "2 of 12 recipes read differently.",
    );
    expect(
      previewSummary({ read: 3, recipes: [rows[0]], unread: ["ghost"] }),
    ).toBe(
      "1 of 3 recipes reads differently. 1 recipe couldn’t be read: ghost.",
    );
    /* One recipe with changes: the changes say it. */
    expect(previewSummary({ read: 1, recipes: [rows[0]], unread: [] })).toBe(
      "",
    );
    expect(previewSummary({ read: 0, recipes: [], unread: ["ghost"] })).toBe(
      "1 recipe couldn’t be read: ghost.",
    );
  });

  it("says what a save did", () => {
    expect(savedSummary({ ok: true, updated: ["a"], skipped: 0 })).toBe(
      "Changed the tags of 1 recipe.",
    );
    expect(savedSummary({ ok: true, updated: ["a", "b"], skipped: 1 })).toBe(
      "Changed the tags of 2 recipes. 1 change was left out, because the recipe changed since it was read.",
    );
    expect(savedSummary({ ok: true, updated: [], skipped: 2 })).toBe(
      "No tags were changed. 2 changes were left out, because the recipe changed since it was read.",
    );
  });
});

describe("71d previewTagReread", () => {
  it("reads several, lists only those that read differently, and writes nothing", async () => {
    const before = await commits();
    const preview = await read([
      "slow-stew",
      "tomato-salad",
      "plain-cake",
      "ghost",
      "slow-stew",
    ]);
    expect(preview.read).toBe(3);
    expect(preview.unread).toEqual(["ghost"]);
    expect(
      preview.recipes.map((row) => ({
        slug: row.slug,
        name: row.name,
        add: row.add.map((change) => change.tag),
        doubts: row.doubts.map((change) => change.tag),
      })),
    ).toEqual([
      {
        slug: "slow-stew",
        name: "Slow Stew",
        add: [],
        doubts: ["vegetarian", "quick", "beans"],
      },
      {
        slug: "tomato-salad",
        name: "Tomato Salad",
        add: ["quick"],
        doubts: [],
      },
    ]);
    expect(await commits()).toEqual(before);
  });

  it("never proposes a tag the content doesn't have", async () => {
    expect((await read(["tomato-salad"])).recipes).toHaveLength(1);
    await updateRecipe(ctx, "slow-stew", { tags: ["main"] });
    await deleteTerm(ctx, "quick");
    expect((await read(["tomato-salad"])).recipes).toEqual([]);
  });

  it("refuses when signed out, and a malformed post", async () => {
    signedIn = null;
    expect(await previewTagReread(["slow-stew"])).toEqual({
      error: "Sign in to change tags.",
    });
    signedIn = "cook@test.local";
    for (const slugs of [[], "slow-stew", [3], Array(501).fill("a")]) {
      expect(await previewTagReread(slugs)).toEqual({
        error: "Pick between 1 and 500 recipes.",
      });
    }
  });
});

describe("71d saveTagReread", () => {
  it("writes the ticked changes of several recipes as one commit, and nothing unticked", async () => {
    const before = await commits();
    expect(
      await saveTagReread([
        { slug: "slow-stew", add: [], remove: ["quick", "beans"] },
        { slug: "tomato-salad", add: ["quick"], remove: [] },
      ]),
    ).toEqual({
      ok: true,
      updated: ["slow-stew", "tomato-salad"],
      skipped: 0,
    });
    expect(await tagsOf("slow-stew")).toEqual(["main", "vegetarian"]);
    expect(await tagsOf("tomato-salad")).toEqual([
      "salad",
      "vegetarian",
      "quick",
    ]);
    const after = await commits();
    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toBe("Re-read tags (2 recipes)");
  });

  it("makes only a change the recipe still reads: one edited or deleted since is left alone", async () => {
    /* Edited since the dialog read it: it is quick now. */
    await updateRecipe(ctx, "slow-stew", { totalTime: 20 });
    await deleteRecipe(ctx, "plain-cake");
    const before = await commits();
    expect(
      await saveTagReread([
        { slug: "slow-stew", add: [], remove: ["quick", "main"] },
        { slug: "plain-cake", add: ["quick"], remove: [] },
        { slug: "tomato-salad", add: ["dessert"], remove: ["salad"] },
      ]),
    ).toEqual({ ok: true, updated: [], skipped: 5 });
    expect(await tagsOf("slow-stew")).toContain("quick");
    expect(await tagsOf("slow-stew")).toContain("main");
    expect(await tagsOf("tomato-salad")).toEqual(["salad", "vegetarian"]);
    /* Nothing written, nothing committed. */
    expect(await commits()).toEqual(before);
  });

  it("names the recipe when there is one", async () => {
    await saveTagReread([{ slug: "tomato-salad", add: ["quick"], remove: [] }]);
    expect((await commits())[0]).toBe("Re-read tags: tomato-salad");
  });

  it("refuses when signed out, and an empty save", async () => {
    signedIn = null;
    expect(
      await saveTagReread([{ slug: "slow-stew", add: [], remove: ["quick"] }]),
    ).toEqual({ error: "Sign in to change tags." });
    expect(await tagsOf("slow-stew")).toContain("quick");
    signedIn = "cook@test.local";
    expect(await saveTagReread([])).toEqual({
      error: "Tick at least one change.",
    });
  });
});
