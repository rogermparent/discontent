// @vitest-environment node
//
// A Made it note put into the recipe: the recipe's lines and the note's mark
// in one commit of a real git repository, undone the same way, and refused
// whole when the page was behind.

import { mkdtemp, readJson, rm, writeFile } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  addCooked,
  readCooked,
  readCookedLog,
  updateCooked,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import { applyCookedNote } from "../websites/recipe-website/editor/controller/curation/cookedNote";
import {
  createRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import {
  cookedBefore,
  type CookedEntry,
} from "recipe-website-common/util/cookedEntry";
import { readNoteChanges } from "recipe-website-common/util/noteChanges";

let contentDirectory: string;
let git: SimpleGit;
let ctx: CurationContext;
let entry: CookedEntry;

const stored = () =>
  readJson(join(contentDirectory, "recipes/data/pie/recipe.json"));
const lines = async (): Promise<string[]> =>
  (await stored()).ingredients.map(
    (each: { ingredient: string }) => each.ingredient,
  );
const subjects = async () => (await git.log()).all.map((c) => c.message);
const committed = async () =>
  (await git.raw(["show", "--name-only", "--format=", "HEAD"]))
    .trim()
    .split("\n")
    .sort();

/** The save the page makes of what it proposed. */
const changesFor = async (note: string) =>
  readNoteChanges(note, await stored()).flatMap(({ edits }) =>
    edits
      .filter(({ sure }) => sure)
      .map(({ place, was, options, start }) => ({
        place,
        was,
        text: options[start].text,
      })),
  );

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "cooked-note-"));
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
    name: "Pie",
    ingredients: ["1 tsp salt", "3 cloves garlic", "2 cups flour"],
  });
  entry = await addCooked(ctx, {
    recipe: "pie",
    date: "2026-12-12",
    note: "Less salt, more garlic",
  });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

const apply = async (more: Record<string, unknown> = {}) =>
  applyCookedNote(ctx, {
    recipe: "pie",
    entry: entry.id,
    note: entry.note,
    changes: await changesFor(entry.note!),
    applied: "2026-12-20",
    ...more,
  });

describe("applyCookedNote", () => {
  it("writes the lines and the note's mark in one commit", async () => {
    const before = (await subjects()).length;
    await apply();
    expect(await lines()).toEqual([
      '<Multiplyable baseNumber="3/4" /> tsp salt',
      '<Multiplyable baseNumber="4" /> cloves garlic',
      '<Multiplyable baseNumber="2" /> cups flour',
    ]);
    expect(await readCooked(ctx, "pie")).toEqual([
      { ...entry, applied: "2026-12-20" },
    ]);
    const now = await subjects();
    expect(now).toHaveLength(before + 1);
    expect(now[0]).toBe("Change from a note: pie");
    expect(await committed()).toEqual([
      `cooked/${entry.id}.json`,
      "recipes/data/pie/recipe.json",
    ]);
    expect((await git.status()).files).toEqual([]);
  });

  it("asks for nothing on a plan any more", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-11-01", note: "Older" });
    expect(cookedBefore(await readCookedLog(ctx), ["pie"]).pie.note).toBe(
      "Less salt, more garlic",
    );
    await apply();
    expect(cookedBefore(await readCookedLog(ctx), ["pie"]).pie).toEqual({
      last: "2026-12-12",
      times: 2,
    });
  });

  it("is undone to the letter, the note up again", async () => {
    const was = await stored();
    const written = await apply();
    if (written === "changed") throw new Error("changed");
    await apply({
      changes: [...written].reverse().map(({ place, was, text }) => ({
        place,
        was: text,
        text: was,
        exact: true,
      })),
      applied: null,
    });
    expect(await stored()).toEqual(was);
    expect(await readCooked(ctx, "pie")).toEqual([entry]);
    expect((await subjects())[0]).toBe("Undo a note's change: pie");
  });

  it("saves none of it when a line has changed since", async () => {
    const changes = await changesFor(entry.note!);
    await updateRecipe(ctx, "pie", {
      ingredients: ["1 tsp salt", "5 cloves garlic", "2 cups flour"],
    });
    const before = await subjects();
    expect(await apply({ changes })).toBe("changed");
    expect((await lines())[0]).toContain('"1"');
    expect(await readCooked(ctx, "pie")).toEqual([entry]);
    expect(await subjects()).toEqual(before);
  });

  it("refuses when the note says something else now", async () => {
    await updateCooked(ctx, entry.id, { note: "More salt" });
    expect(await apply()).toBe("changed");
  });

  it("keeps the note up when only the recipe is saved", async () => {
    await apply({ applied: undefined });
    expect((await lines())[0]).toContain("3/4");
    expect(await readCooked(ctx, "pie")).toEqual([entry]);
  });

  it("marks a note done with on its own", async () => {
    await apply({ changes: [] });
    expect((await subjects())[0]).toBe("Done with a note: Pie");
    expect(await committed()).toEqual([`cooked/${entry.id}.json`]);
  });

  it("refuses another recipe's note", async () => {
    await createRecipe(ctx, { name: "Cake", ingredients: ["1 tsp salt"] });
    await expect(
      applyCookedNote(ctx, {
        recipe: "cake",
        entry: entry.id,
        note: entry.note,
        changes: [],
        applied: "2026-12-20",
      }),
    ).rejects.toThrow("another recipe's");
  });

  it("is a new wish once the note is changed, not once its day is", async () => {
    await apply();
    expect(
      await updateCooked(ctx, entry.id, { date: "2026-12-11" }),
    ).toMatchObject({ applied: "2026-12-20" });
    expect(
      await updateCooked(ctx, entry.id, { note: "Even less salt" }),
    ).not.toHaveProperty("applied");
  });
});
