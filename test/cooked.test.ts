// @vitest-environment node
//
// The cooked log (71f, "Made it"): one file per cooking under `cooked/` in a
// real git repository, so every write's commit is observable.

import {
  mkdtemp,
  mkdirp,
  pathExists,
  readdir,
  readJson,
  rm,
  writeFile,
} from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simpleGit, type SimpleGit } from "simple-git";
import { derivedContentPaths } from "@discontent/cms/content/derivedPaths";
import { closeCachedEnvironments } from "@discontent/cms/lmdb/environmentCache";

import type { CurationContext } from "../websites/recipe-website/editor/controller/curation/context";
import { recipeContentTypes } from "../websites/recipe-website/editor/controller/contentTypes";
import {
  addCooked,
  readCooked,
  readCookedLog,
  removeCooked,
  updateCooked,
} from "../websites/recipe-website/editor/controller/curation/cooked";
import {
  createRecipe,
  deleteRecipe,
  updateRecipe,
} from "../websites/recipe-website/editor/controller/curation/recipes";
import { changesOnlyUnindexed } from "../websites/recipe-website/editor/controller/curation/unindexed";
import {
  cookedSummary,
  isCookedDay,
  localDay,
} from "recipe-website-common/util/cookedEntry";
import { revalidatedPaths, resetRevalidatedPaths } from "./stub_cache";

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
const { changeCooked, forgetCooked, logCooked } =
  await import("../websites/recipe-website/editor/controller/actions/cooked");

const head = async () => (await git.revparse(["HEAD"])).trim();
const subjects = async () => (await git.log()).all.map((c) => c.message);

beforeEach(async () => {
  contentDirectory = await mkdtemp(join(tmpdir(), "cooked-"));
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
  await createRecipe(ctx, { name: "Pie" });
});

afterEach(async () => {
  await closeCachedEnvironments();
  await rm(contentDirectory, { recursive: true, force: true });
});

describe("the cooked log", () => {
  it("is empty, and makes no directory, before anything is logged", async () => {
    expect(await readCookedLog(ctx)).toEqual([]);
    expect(await pathExists(join(contentDirectory, "cooked"))).toBe(false);
  });

  it("logs a cooking as one file in one commit", async () => {
    const before = await head();
    const entry = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-12",
      note: "  Less salt.\nLonger rest.  ",
    });
    expect(entry).toMatchObject({
      recipe: "pie",
      name: "Pie",
      date: "2026-12-12",
      note: "Less salt.\nLonger rest.",
    });
    expect(await readdir(join(contentDirectory, "cooked"))).toEqual([
      `${entry.id}.json`,
    ]);
    expect(
      await readJson(join(contentDirectory, "cooked", `${entry.id}.json`)),
    ).toEqual({
      recipe: "pie",
      name: "Pie",
      date: "2026-12-12",
      note: "Less salt.\nLonger rest.",
    });
    expect((await subjects())[0]).toBe("Made it: Pie (2026-12-12)");
    expect((await git.status()).isClean()).toBe(true);
    /* A synced entry costs the other machine no reindex. */
    expect(
      await changesOnlyUnindexed(contentDirectory, before, await head()),
    ).toBe(true);
  });

  it("reads the newest day first, the last logged first on one day", async () => {
    const first = await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    const older = await addCooked(ctx, { recipe: "pie", date: "2026-11-01" });
    expect((await readCookedLog(ctx)).map(({ id }) => id)).toEqual([
      second.id,
      first.id,
      older.id,
    ]);
  });

  it("changes a day or a note, clears a note, and commits nothing for no change", async () => {
    const { id } = await addCooked(ctx, {
      recipe: "pie",
      date: "2026-12-10",
      note: "Less salt",
    });
    await updateCooked(ctx, id, { date: "2026-12-11" });
    expect(await readCookedLog(ctx)).toMatchObject([
      { date: "2026-12-11", note: "Less salt" },
    ]);
    const before = await head();
    await updateCooked(ctx, id, { date: "2026-12-11", note: "Less salt" });
    expect(await head()).toBe(before);
    await updateCooked(ctx, id, { note: "" });
    expect((await readCookedLog(ctx))[0]).not.toHaveProperty("note");
  });

  it("removes an entry in a commit, and says when it is gone", async () => {
    const { id } = await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await removeCooked(ctx, id);
    expect(await readCookedLog(ctx)).toEqual([]);
    expect((await subjects())[0]).toBe("Remove made it: Pie (2026-12-10)");
    expect((await git.status()).isClean()).toBe(true);
    await expect(removeCooked(ctx, id)).rejects.toMatchObject({
      code: "not_found",
    });
    /* An id is a file name: never a path. */
    await expect(
      removeCooked(ctx, "../recipes/data/pie/recipe"),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("refuses a recipe that isn't there, a bad day and a day to come", async () => {
    const before = await head();
    await expect(
      addCooked(ctx, { recipe: "cake", date: "2026-12-10" }),
    ).rejects.toMatchObject({ code: "unknown_recipe" });
    for (const date of ["2026-02-30", "12/10/2026", "2999-01-01"]) {
      await expect(
        addCooked(ctx, { recipe: "pie", date }),
      ).rejects.toMatchObject({ code: "validation" });
    }
    expect(await head()).toBe(before);
    expect(await readCookedLog(ctx)).toEqual([]);
  });

  it("skips a file that is no entry", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await mkdirp(join(contentDirectory, "cooked"));
    const bad = join(
      contentDirectory,
      "cooked",
      "01kd0000000000000000000000.json",
    );
    await writeFile(bad, "<<<<<<< HEAD");
    expect(await readCookedLog(ctx)).toHaveLength(1);
    await writeFile(bad, '{"recipe":"pie","name":"Pie","date":"soon"}');
    expect(await readCookedLog(ctx)).toHaveLength(1);
  });

  it("follows a rename in the rename's one commit", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10", note: "Hot" });
    const commits = (await subjects()).length;
    const result = await updateRecipe(ctx, "pie", { slug: "custard-pie" });
    expect(await subjects()).toHaveLength(commits + 1);
    expect((await git.status()).isClean()).toBe(true);
    expect(await readCooked(ctx, "custard-pie")).toMatchObject([
      { recipe: "custard-pie", note: "Hot" },
    ]);
    /* Not counted as a shopping item. */
    expect(result.relinked).not.toHaveProperty("shoppingItems");
  });

  it("finds an entry synced in under a former slug", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    expect(await readCooked(ctx, "custard-pie")).toEqual([]);
    expect(await readCooked(ctx, "custard-pie", ["pie"])).toHaveLength(1);
  });

  it("keeps what was cooked when the recipe is deleted", async () => {
    await addCooked(ctx, { recipe: "pie", date: "2026-12-10" });
    await deleteRecipe(ctx, "pie");
    expect(await readCookedLog(ctx)).toMatchObject([{ name: "Pie" }]);
  });
});

describe("the recipe page's actions", () => {
  beforeEach(() => resetRevalidatedPaths());

  it("writes nothing for a guest", async () => {
    signedIn = null;
    const fields = { date: "2026-12-10", note: "" };
    const before = await head();
    for (const answer of [
      await logCooked("pie", fields),
      await changeCooked("pie", "01kd0000000000000000000000", fields),
      await forgetCooked("pie", "01kd0000000000000000000000"),
    ]) {
      expect(answer).toEqual({ error: "Sign in to log what you made." });
    }
    expect(await head()).toBe(before);
  });

  it("logs as whoever is signed in, and refreshes the recipe's page", async () => {
    signedIn = "cook@test.local";
    expect(
      await logCooked("pie", { date: "2026-12-10", note: "Less salt" }),
    ).toEqual({ ok: true });
    expect((await git.log()).latest?.author_email).toBe("cook@test.local");
    expect(revalidatedPaths).toMatchObject([{ path: "/recipe/pie" }]);
    /* A refusal says why in words, not "Invalid input". */
    expect(await logCooked("pie", { date: "2999-01-01", note: "" })).toEqual({
      error: "The date is in the future",
    });
  });
});

describe("the words", () => {
  const entry = (date: string) => ({
    id: date,
    recipe: "pie",
    name: "Pie",
    date,
  });

  it("sums up the log", () => {
    expect(cookedSummary([])).toBeUndefined();
    expect(cookedSummary([entry("2026-12-12")])).toBe(
      "Made once, on Dec 12, 2026",
    );
    expect(cookedSummary([entry("2026-12-12"), entry("2026-11-01")])).toBe(
      "Made 2 times, last on Dec 12, 2026",
    );
  });

  it("knows a day", () => {
    expect(isCookedDay("2028-02-29")).toBe(true);
    expect(isCookedDay("2026-02-29")).toBe(false);
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
